(() => {
  const archive = globalThis.MoodleCourseArchive ??= {};
  const encoder = new TextEncoder();
  const utf8Flag = 0x0800;
  const zipVersion = 20;
  const firstDosDate = 0x0021;
  const max32 = 0xffffffff;
  const max16 = 0xffff;
  const endLength = 22;
  const invalidSegment = /[\\<>:"|?*\x00-\x1f\uD800-\uDFFF]|[. ]$/u;
  const windowsDevice = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]) *(?:\.|$)/i;
  const crcTable = new Uint32Array(256);

  for (let byte = 0; byte < crcTable.length; byte++) {
    let crc = byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    crcTable[byte] = crc;
  }

  function crc32(bytes) {
    let crc = max32;
    for (const byte of bytes) {
      crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ max32) >>> 0;
  }

  function registerPath(path, directory, paths) {
    const segments = (directory ? path.slice(0, -1) : path).split('/');
    if (segments.some(segment => !segment || invalidSegment.test(segment) || windowsDevice.test(segment))) {
      throw new Error(`ZIP 中的路径无效：${path}`);
    }

    let current = '';
    for (const [index, segment] of segments.entries()) {
      current = index ? `${current}/${segment}` : segment;
      const explicit = index === segments.length - 1;
      const isDirectory = directory || !explicit;
      const key = current.normalize('NFC').toLowerCase();
      const previous = paths.get(key);

      if (previous && (previous.path !== current || previous.directory !== isDirectory ||
          (previous.explicit && explicit))) {
        throw new Error(`ZIP 中的路径冲突：${path}`);
      }
      if (!previous || explicit) {
        paths.set(key, { path: current, directory: isDirectory, explicit });
      }
    }
  }

  // Header field offsets follow PKWARE APPNOTE sections 4.3.7, 4.3.12 and 4.3.16.
  function localHeader(name, size, crc) {
    const header = new Uint8Array(30 + name.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, zipVersion, true);
    view.setUint16(6, utf8Flag, true);
    view.setUint16(12, firstDosDate, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, size, true);
    view.setUint32(22, size, true);
    view.setUint16(26, name.length, true);
    header.set(name, 30);
    return header;
  }

  function centralHeader(name, size, crc, offset, directory) {
    const header = new Uint8Array(46 + name.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(4, zipVersion, true);
    view.setUint16(6, zipVersion, true);
    view.setUint16(8, utf8Flag, true);
    view.setUint16(14, firstDosDate, true);
    view.setUint32(16, crc, true);
    view.setUint32(20, size, true);
    view.setUint32(24, size, true);
    view.setUint16(28, name.length, true);
    view.setUint32(38, directory ? 0x10 : 0x20, true);
    view.setUint32(42, offset, true);
    header.set(name, 46);
    return header;
  }

  function endRecord(count, centralSize, centralOffset) {
    const record = new Uint8Array(endLength);
    const view = new DataView(record.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(8, count, true);
    view.setUint16(10, count, true);
    view.setUint32(12, centralSize, true);
    view.setUint32(16, centralOffset, true);
    return record;
  }

  archive.createZip = function createZip(entries) {
    if (entries.length >= max16) {
      throw new Error('ZIP 内的条目过多。');
    }

    const localParts = [];
    const centralParts = [];
    const paths = new Map();
    let localSize = 0;
    let centralSize = 0;

    for (const { path, bytes } of entries) {
      const directory = path.endsWith('/');
      registerPath(path, directory, paths);
      if (directory ? bytes !== undefined : !(bytes instanceof Uint8Array)) {
        throw new Error(`ZIP 条目数据无效：${path}`);
      }

      const name = encoder.encode(path);
      const size = bytes?.byteLength ?? 0;
      const nextLocalSize = localSize + 30 + name.length + size;
      const nextCentralSize = centralSize + 46 + name.length;
      if (name.length > max16 || nextLocalSize + nextCentralSize + endLength >= max32) {
        throw new Error(`ZIP 超出可归档范围：${path}`);
      }

      const crc = directory ? 0 : crc32(bytes);
      localParts.push(localHeader(name, size, crc));
      if (size) localParts.push(bytes);
      centralParts.push(centralHeader(name, size, crc, localSize, directory));
      localSize = nextLocalSize;
      centralSize = nextCentralSize;
    }

    return new Blob([...localParts, ...centralParts, endRecord(entries.length, centralSize, localSize)], {
      type: 'application/zip',
    });
  };
})();
