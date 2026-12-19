"""Create and verify the deterministic source distribution using only Python's standard library."""

import json
from pathlib import Path
import sys
import zipfile


def require(condition):
    if not condition:
        raise ValueError("Unexpected Make distribution layout")


def build(source, archive, names):
    with zipfile.ZipFile(archive, "x", compression=zipfile.ZIP_STORED) as target:
        for name in names:
            record = zipfile.ZipInfo(name, date_time=(2000, 1, 1, 0, 0, 0))
            record.create_system = 3
            record.external_attr = 0o100644 << 16
            target.writestr(record, (source / name).read_bytes())


def main():
    source, archive, consumer = map(Path, sys.argv[1:])
    names = json.load(sys.stdin)
    require(names and sorted(set(names)) == names)
    for name in names:
        path = Path(name)
        require(not path.is_absolute() and ".." not in path.parts and "\\" not in name)
    build(source, archive, names)
    second = archive.with_suffix(".repeat.zip")
    build(source, second, names)
    require(archive.read_bytes() == second.read_bytes())
    consumer.mkdir()
    with zipfile.ZipFile(archive) as package:
        require(package.testzip() is None and package.namelist() == names)
        for name in names:
            data = package.read(name)
            require(data == (source / name).read_bytes())
            target = consumer / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)


if __name__ == "__main__":
    main()
