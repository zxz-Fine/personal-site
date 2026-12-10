import fs from 'node:fs';
import path from 'node:path';
import type { FootprintsPayload } from '../scripts/footprints/types';

export interface FootprintsSummary {
  provinceCount: number;
  cityCount: number;
  recordCount: number;
  recentCities: { city: string; province: string; date: string; place: string }[];
}

// 构建期读取足迹摘要（优先私有真实数据，缺省回退公开示例），供首页与版权页联动展示
export function loadFootprintsSummary(): FootprintsSummary {
  const dataDir = path.join(process.cwd(), 'public', 'footprints', 'data');
  const realPath = path.join(dataDir, 'footprints.real.json');
  const samplePath = path.join(dataDir, 'footprints.json');
  const targetPath = fs.existsSync(realPath) ? realPath : samplePath;
  if (!fs.existsSync(targetPath)) {
    return { provinceCount: 0, cityCount: 0, recordCount: 0, recentCities: [] };
  }
  const payload: FootprintsPayload = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
  const citySet = new Set<string>();
  const recentCities: FootprintsSummary['recentCities'] = [];
  const sorted = [...(payload.records ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  for (const r of sorted) {
    if (!r.city) continue;
    if (!citySet.has(r.city)) {
      citySet.add(r.city);
      if (recentCities.length < 4) {
        recentCities.push({
          city: r.city,
          province: r.province,
          date: r.date.slice(0, 7),
          place: r.place || r.title,
        });
      }
    }
  }
  return {
    provinceCount: (payload.provinces ?? []).length,
    cityCount: citySet.size,
    recordCount: sorted.length,
    recentCities,
  };
}
