"""Activate the registered Windows app with its normal package identity."""
import ctypes
import sys
import uuid
from ctypes import wintypes


def guid(value):
    return ctypes.create_string_buffer(uuid.UUID(value).bytes_le)


def activate(port):
    if not 1024 <= port <= 65535:
        raise ValueError("Invalid local port")
    ole = ctypes.OleDLL("ole32")
    ole.CoInitialize(None)
    manager = ctypes.c_void_p()
    # IApplicationActivationManager.ActivateApplication follows the three IUnknown methods.
    ole.CoCreateInstance(
        guid("45ba127d-10a8-46ea-8ab7-56ea9078943c"), None, 4,
        guid("2e941141-7f97-4756-ba1d-9decde894a3d"), ctypes.byref(manager)
    )
    table = ctypes.cast(manager, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
    start = ctypes.WINFUNCTYPE(
        ctypes.c_long, ctypes.c_void_p, wintypes.LPCWSTR, wintypes.LPCWSTR,
        wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)
    )(table[3])
    pid = wintypes.DWORD()
    result = start(
        manager, "OpenAI.Codex_2p2nqsd0c76g0!App",
        f"--remote-debugging-address=127.0.0.1 --remote-debugging-port={port}",
        0, ctypes.byref(pid)
    )
    if result < 0:
        raise OSError(f"Desktop activation failed (0x{result & 0xffffffff:08x})")


if __name__ == "__main__":
    activate(int(sys.argv[1]))
