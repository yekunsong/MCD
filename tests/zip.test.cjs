const assert = require('node:assert/strict');
const { test } = require('node:test');
require('../extension/zip.js');

const { createZip } = globalThis.MoodleCourseArchive;
const encoder = new TextEncoder();

function inspectZip(buffer) {
  const end = buffer.length - 22;
  assert.equal(buffer.readUInt32LE(end), 0x06054b50);
  const count = buffer.readUInt16LE(end + 10);
  assert.equal(buffer.readUInt16LE(end + 8), count);
  let central = buffer.readUInt32LE(end + 16);
  assert.equal(central + buffer.readUInt32LE(end + 12), end);

  const entries = [];
  let nextLocal = 0;
  for (let index = 0; index < count; index++) {
    assert.equal(buffer.readUInt32LE(central), 0x02014b50);
    assert.equal(buffer.readUInt16LE(central + 8), 0x0800);
    assert.equal(buffer.readUInt16LE(central + 10), 0);
    const nameLength = buffer.readUInt16LE(central + 28);
    const name = buffer.toString('utf8', central + 46, central + 46 + nameLength);
    const size = buffer.readUInt32LE(central + 24);
    const crc = buffer.readUInt32LE(central + 16);
    const attributes = buffer.readUInt32LE(central + 38);
    const local = buffer.readUInt32LE(central + 42);
    assert.equal(local, nextLocal);
    assert.equal(buffer.readUInt32LE(local), 0x04034b50);
    assert.equal(buffer.readUInt16LE(local + 6), 0x0800);
    assert.equal(buffer.readUInt16LE(local + 8), 0);
    assert.equal(buffer.readUInt32LE(local + 14), crc);
    assert.equal(buffer.readUInt32LE(local + 18), size);
    assert.equal(buffer.readUInt32LE(local + 22), size);
    assert.equal(buffer.readUInt16LE(local + 26), nameLength);
    const dataStart = local + 30 + nameLength;
    assert.equal(buffer.toString('utf8', local + 30, dataStart), name);
    entries.push({ name, crc, attributes, data: buffer.subarray(dataStart, dataStart + size) });
    nextLocal = dataStart + size;
    central += 46 + nameLength;
  }

  assert.equal(nextLocal, buffer.readUInt32LE(end + 16));
  assert.equal(central, end);
  return entries;
}

test('writes UTF-8, CRC32, directory attributes, and local offsets in input order', async () => {
  const inputs = [
    { path: '课程/第一节/' },
    { path: '课程/第一节/说明.txt', bytes: encoder.encode('123456789') },
    { path: '课程/第一节/📎.bin', bytes: new Uint8Array([0, 255, 28, 99]) },
    { path: '课程/空文件.txt', bytes: new Uint8Array() },
  ];
  const zip = createZip(inputs);
  assert.equal(zip.type, 'application/zip');

  const entries = inspectZip(Buffer.from(await zip.arrayBuffer()));
  assert.deepEqual(entries.map(entry => entry.name), inputs.map(entry => entry.path));
  assert.equal(entries[0].attributes, 0x10);
  assert.equal(entries[1].crc, 0xcbf43926);
  assert.equal(entries[3].attributes, 0x20);
  assert.equal(entries[3].crc, 0);
  for (const [index, input] of inputs.entries()) {
    assert.deepEqual(entries[index].data, Buffer.from(input.bytes ?? []));
  }
});

test('accepts an empty archive and explicit directories after their children', async () => {
  assert.deepEqual(inspectZip(Buffer.from(await createZip([]).arrayBuffer())), []);
  const zip = createZip([{ path: 'folder/empty.txt', bytes: new Uint8Array() }, { path: 'folder/' }]);
  const entries = inspectZip(Buffer.from(await zip.arrayBuffer()));
  assert.deepEqual(entries.map(entry => entry.name), ['folder/empty.txt', 'folder/']);
});

test('rejects unsafe paths, extraction conflicts, and ZIP32 overflow markers', () => {
  const empty = new Uint8Array();
  const invalidPaths = ['../file', '/file', 'a//file', 'C:/file', 'a\\file', 'a/CON .txt', 'a. /file', '\ud800'];
  for (const path of invalidPaths) {
    assert.throws(() => createZip([{ path, bytes: empty }]), /路径无效/);
  }
  assert.throws(() => createZip([{ path: 'a/', bytes: empty }]), /数据无效/);
  assert.throws(() => createZip([{ path: 'a' }]), /数据无效/);
  assert.throws(() => createZip([{ path: 'a', bytes: empty }, { path: 'A', bytes: empty }]), /路径冲突/);
  assert.throws(() => createZip([{ path: 'a', bytes: empty }, { path: 'a/b', bytes: empty }]), /路径冲突/);
  assert.throws(() => createZip([{ path: 'a/b', bytes: empty }, { path: 'a', bytes: empty }]), /路径冲突/);
  assert.throws(() => createZip([{ path: 'a'.repeat(0x10000), bytes: empty }]), /可归档范围/);
  assert.throws(() => createZip(Array(0xffff)), /条目过多/);
});
