# Metadata Remote - Intelligent audio metadata editor
# Copyright (C) 2025 Dr. William Nelson Leonard
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""
Fetching album art from a web address for Metadata Remote

The server makes this request on behalf of whoever uses the page, so it must not
become a way to reach things only the server can reach (its own services, other
machines on its network, cloud metadata endpoints). Every request, including each
step of a redirect, therefore goes through the same checks:

- http and https only, no credentials in the address;
- the host is resolved once, every address it resolves to must be a public one,
  and the connection is made to that checked address (a second DNS answer cannot
  slip in between the check and the connection);
- the answer is limited in size and in time, and must be an image.
"""
import base64
import http.client
import ipaddress
import socket
import ssl
import threading
import time
from io import BytesIO
from urllib.parse import urlsplit, urljoin, quote

from PIL import Image

from config import MUSICBRAINZ_USER_AGENT, logger

MAX_IMAGE_BYTES = 10 * 1024 * 1024   # Largest image accepted
MAX_IMAGE_DIMENSION = 10000          # Largest width or height accepted, in pixels
MAX_URL_LENGTH = 2048
MAX_REDIRECTS = 3
SOCKET_TIMEOUT = 10                  # Seconds for connecting and for each single wait on the server
TOTAL_TIMEOUT = 20                   # Seconds for the whole fetch, redirects included

# Image types the album art writer can embed, by Pillow's format name
IMAGE_MIME_TYPES = {
    'JPEG': 'image/jpeg',
    'PNG': 'image/png',
    'GIF': 'image/gif',
    'WEBP': 'image/webp',
}


class ImageFetchError(Exception):
    """A fetch that was refused or failed. The message is written for the user."""


def _address_allowed(ip):
    """Whether an IP address is a public one (not loopback, private, link-local, reserved or multicast)"""
    if ip.version == 6 and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def _resolve_public(host, port):
    """
    Resolve a host name and return (family, sockaddr) of the address to connect to.
    Refuses the host if any of its addresses is not public.
    """
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError):
        raise ImageFetchError('The address could not be found')

    candidates = []
    for family, _type, _proto, _name, sockaddr in infos:
        try:
            ip = ipaddress.ip_address(sockaddr[0].split('%')[0])
        except ValueError:
            raise ImageFetchError('The address could not be found')
        if not _address_allowed(ip):
            raise ImageFetchError('Addresses on the local network are not allowed')
        candidates.append((family, sockaddr))

    if not candidates:
        raise ImageFetchError('The address could not be found')
    return candidates[0]


def _connect_pinned(connection):
    """Open the socket of a connection to the address that was checked, not to its host name"""
    family, sockaddr = connection.pinned_address
    sock = socket.socket(family, socket.SOCK_STREAM)
    try:
        sock.settimeout(connection.timeout)
        sock.connect(sockaddr)
    except Exception:
        sock.close()
        raise
    return sock


class _PinnedHTTPConnection(http.client.HTTPConnection):
    def __init__(self, host, port, pinned_address):
        super().__init__(host, port, timeout=SOCKET_TIMEOUT)
        self.pinned_address = pinned_address

    def connect(self):
        self.sock = _connect_pinned(self)


class _PinnedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, host, port, pinned_address):
        super().__init__(host, port, timeout=SOCKET_TIMEOUT, context=ssl.create_default_context())
        self.pinned_address = pinned_address

    def connect(self):
        # The certificate is still checked against the host name
        self.sock = self._context.wrap_socket(_connect_pinned(self), server_hostname=self.host)


def _parse_url(url):
    """Check an address and return (scheme, host, port, request_target)"""
    if len(url) > MAX_URL_LENGTH:
        raise ImageFetchError('The address is too long')
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        raise ImageFetchError('Not a valid image address')

    if parts.scheme not in ('http', 'https'):
        raise ImageFetchError('Only http and https addresses are allowed')
    if not parts.hostname or parts.username is not None or parts.password is not None:
        raise ImageFetchError('Not a valid image address')

    # Host names outside ASCII are sent in their encoded form
    try:
        host = parts.hostname.encode('idna').decode('ascii') if not parts.hostname.isascii() else parts.hostname
    except UnicodeError:
        raise ImageFetchError('Not a valid image address')

    if port is None:
        port = 443 if parts.scheme == 'https' else 80

    # Percent-encode what an address bar would accept as typed (spaces, accented letters)
    target = quote(parts.path or '/', safe="/%:@!$&'()*+,;=~-._")
    if parts.query:
        target += '?' + quote(parts.query, safe="/%:@!$&'()*+,;=~-._?")
    return parts.scheme, host, port, target


def _request(url, deadline):
    """
    Make one request. Returns ('redirect', address) or ('body', bytes).
    """
    scheme, host, port, target = _parse_url(url)
    pinned_address = _resolve_public(host, port)
    connection_class = _PinnedHTTPSConnection if scheme == 'https' else _PinnedHTTPConnection
    connection = connection_class(host, port, pinned_address)
    watchdog = None
    try:
        connection.connect()
        
        # The socket timeout only limits each single wait. A server that keeps sending a
        # little at a time would never trip it, so the connection is cut at the deadline.
        sock = connection.sock
        def cut_connection():
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
        watchdog = threading.Timer(max(0.0, deadline - time.monotonic()), cut_connection)
        watchdog.daemon = True
        watchdog.start()
        
        connection.request('GET', target, headers={
            'User-Agent': MUSICBRAINZ_USER_AGENT,
            'Accept': 'image/*',
            'Accept-Encoding': 'identity',
        })
        response = connection.getresponse()
        
        if response.status in (301, 302, 303, 307, 308):
            location = response.getheader('Location')
            if not location:
                raise ImageFetchError('The server sent a redirect without an address')
            return 'redirect', urljoin(url, location)
        if response.status != 200:
            raise ImageFetchError(f'The server answered with an error ({response.status})')
        
        declared = response.getheader('Content-Length')
        if declared and declared.isdigit() and int(declared) > MAX_IMAGE_BYTES:
            raise ImageFetchError('The image is larger than 10 MB')
        
        # Read in pieces and stop as soon as the size limit is passed
        chunks = []
        received = 0
        while True:
            chunk = response.read1(64 * 1024)
            if not chunk:
                break
            received += len(chunk)
            if received > MAX_IMAGE_BYTES:
                raise ImageFetchError('The image is larger than 10 MB')
            chunks.append(chunk)
        if time.monotonic() > deadline:
            # The watchdog cut the connection: what arrived is not the whole answer
            raise ImageFetchError('The server took too long to answer')
        return 'body', b''.join(chunks)
    except ImageFetchError:
        raise
    except (OSError, http.client.HTTPException):
        if time.monotonic() > deadline:
            raise ImageFetchError('The server took too long to answer')
        raise
    finally:
        if watchdog is not None:
            watchdog.cancel()
        connection.close()


def _image_mime_type(image_bytes):
    """MIME type of image data, from the data itself. Refuses anything that is not a supported image."""
    try:
        image = Image.open(BytesIO(image_bytes))
        image_format = image.format
        width, height = image.size
        image.verify()
    except Exception:
        raise ImageFetchError('The address does not lead to an image')

    if image_format not in IMAGE_MIME_TYPES:
        raise ImageFetchError('This image format is not supported (use JPEG, PNG, GIF or WebP)')
    if width > MAX_IMAGE_DIMENSION or height > MAX_IMAGE_DIMENSION:
        raise ImageFetchError('The image is too large')
    return IMAGE_MIME_TYPES[image_format]


def fetch_image_as_data_url(url):
    """
    Fetch an image from a web address.

    Args:
        url: http or https address of the image

    Returns:
        str: the image as a data URL ("data:image/jpeg;base64,..."), the form the
             page uses for album art that has not been saved yet

    Raises:
        ImageFetchError: if the address is refused, cannot be reached or is not an image.
                         The message can be shown to the user.
    """
    url = (url or '').strip()
    if not url:
        raise ImageFetchError('No image address given')

    deadline = time.monotonic() + TOTAL_TIMEOUT
    try:
        body = None
        for _hop in range(MAX_REDIRECTS + 1):
            kind, value = _request(url, deadline)
            if kind == 'body':
                body = value
                break
            url = value   # Checked from scratch on the next round
            if time.monotonic() > deadline:
                raise ImageFetchError('The server took too long to answer')
        if body is None:
            raise ImageFetchError('The address redirects too many times')
    except ImageFetchError:
        raise
    except ssl.SSLCertVerificationError:
        raise ImageFetchError("The server's certificate could not be verified")
    except (socket.timeout, TimeoutError):
        raise ImageFetchError('The server took too long to answer')
    except (OSError, http.client.HTTPException) as e:
        logger.info(f"Image fetch failed: {type(e).__name__}: {e}")
        raise ImageFetchError('The server could not be reached')

    mime_type = _image_mime_type(body)
    return f"data:{mime_type};base64,{base64.b64encode(body).decode('ascii')}"
