export function selectLatestViettelRecord<T extends { dateCreate?: string | null }>(records: T[]): T | null {
  if (records.length === 0) return null;
  if (records.length === 1) return records[0];
  const dated = records.map((record) => ({ record, time: Date.parse(record.dateCreate ?? '') }));
  if (dated.some(({ time }) => !Number.isFinite(time))) return null;
  dated.sort((a, b) => b.time - a.time);
  return dated[0].time === dated[1].time ? null : dated[0].record;
}
