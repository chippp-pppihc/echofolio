import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse";
import { db } from "../server/db.mjs";

const inputPath = process.argv[2];
if (!inputPath) {
  console.error("用法：npm run dictionary:import -- ./ecdict.csv");
  process.exit(1);
}

const absolutePath = path.resolve(inputPath);
if (!fs.existsSync(absolutePath)) {
  console.error(`文件不存在：${absolutePath}`);
  process.exit(1);
}

const insert = db.prepare(`
  INSERT INTO dictionary (
    word, phonetic, definition, translation, pos,
    collins, oxford, tag, bnc, frq, exchange
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(word) DO UPDATE SET
    phonetic = excluded.phonetic,
    definition = excluded.definition,
    translation = excluded.translation,
    pos = excluded.pos,
    collins = excluded.collins,
    oxford = excluded.oxford,
    tag = excluded.tag,
    bnc = excluded.bnc,
    frq = excluded.frq,
    exchange = excluded.exchange
`);

let count = 0;
let headers = null;
const parser = fs.createReadStream(absolutePath).pipe(
  parse({
    bom: true,
    relax_column_count: true,
    skip_empty_lines: true
  })
);

db.exec("BEGIN IMMEDIATE");
try {
  for await (const row of parser) {
    if (!headers) {
      headers = row.map((item) => String(item).trim());
      continue;
    }
    const record = Object.fromEntries(
      headers.map((header, index) => [header, row[index] ?? ""])
    );
    if (!record.word) continue;
    insert.run(
      record.word,
      record.phonetic || "",
      record.definition || "",
      record.translation || "",
      record.pos || "",
      Number(record.collins || 0) || null,
      Number(record.oxford || 0) || null,
      record.tag || "",
      Number(record.bnc || 0) || null,
      Number(record.frq || 0) || null,
      record.exchange || ""
    );
    count += 1;
    if (count % 50000 === 0) console.log(`已导入 ${count.toLocaleString()} 条`);
  }
  db.exec("COMMIT");
  console.log(`完成：共导入 ${count.toLocaleString()} 条词典数据`);
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
