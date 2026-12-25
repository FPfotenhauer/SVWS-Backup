import zlib from 'node:zlib';

/** Datei für ein Testarchiv. */
export type ZipDatei = { name: string; inhalt: Buffer; gespeichert?: boolean; flags?: number; falscheCrc?: boolean };

/** Baut ein ZIP-Archiv im Speicher. */
export function baueZip(dateien: ZipDatei[]): Buffer {
  const lokal: Buffer[] = [];
  const zentral: Buffer[] = [];
  let position = 0;
  for (const d of dateien) {
    const daten = d.gespeichert ? d.inhalt : zlib.deflateRawSync(d.inhalt);
    const name = Buffer.from(d.name);
    const felder = Buffer.alloc(26);
    felder.writeUInt16LE(20, 0);
    felder.writeUInt16LE(d.flags ?? 0, 2);
    felder.writeUInt16LE(d.gespeichert ? 0 : 8, 4);
    felder.writeUInt32LE(d.falscheCrc ? 1 : zlib.crc32(d.inhalt), 10);
    felder.writeUInt32LE(daten.length, 14);
    felder.writeUInt32LE(d.inhalt.length, 18);
    felder.writeUInt16LE(name.length, 22);
    lokal.push(Buffer.from('PK\x03\x04', 'latin1'), felder, name, daten);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(position, 10);
    zentral.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), felder, rest, name);
    position += 30 + name.length + daten.length;
  }
  const verzeichnis = Buffer.concat(zentral);
  const ende = Buffer.alloc(22);
  ende.write('PK\x05\x06', 0, 'latin1');
  ende.writeUInt16LE(dateien.length, 8);
  ende.writeUInt16LE(dateien.length, 10);
  ende.writeUInt32LE(verzeichnis.length, 12);
  ende.writeUInt32LE(position, 16);
  return Buffer.concat([...lokal, verzeichnis, ende]);
}
