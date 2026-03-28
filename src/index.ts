import { Hono } from 'hono';

type Bindings = {
  DB: D1Database;
  VMID: string;
  BILIBILI_COOKIES?: string;
};

const app = new Hono<{ Bindings: Bindings }>();

app.get('/', (c) => {
  return c.text('Bilibili Archiver is running! Endpoints: /likes, /coins, /sync');
});

// View archived liked videos
app.get('/likes', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM video_archive WHERE source = "like" ORDER BY archived_at DESC LIMIT 100').all();
  return c.json(results);
});

// View archived coined videos
app.get('/coins', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM video_archive WHERE source = "coin" ORDER BY archived_at DESC LIMIT 100').all();
  return c.json(results);
});

// Manual sync endpoint
app.post('/sync', async (c) => {
  const full = c.req.query('full') === 'true';
  const result = await syncAll(c.env, full);
  return c.json(result);
});

async function syncAll(env: Bindings, isFullSync: boolean = false) {
  const vmid = env.VMID || '23174163';
  const cookies = env.BILIBILI_COOKIES || '';

  const results = {
    likes: await syncPaginated(vmid, cookies, env.DB, 'like', isFullSync),
    coins: await syncPaginated(vmid, cookies, env.DB, 'coin', isFullSync),
  };

  return results;
}

async function syncPaginated(vmid: string, cookies: string, db: D1Database, type: 'like' | 'coin', isFullSync: boolean) {
  let totalSaved = 0;
  // 游客无限制接口的粗略上限：点赞最多约 20条，投币可能只能看前几个。
  // 全量同步拉满页数，增量(diff)则只看前 1-2 页，或者遇到全老数据时停止。
  const maxPages = isFullSync ? 20 : 2;
  const pageSize = type === 'like' ? 20 : 30; // Coins API typically returns more or less, but we paginate anyway.

  for (let pn = 1; pn <= maxPages; pn++) {
    const url = type === 'like'
      ? `https://api.bilibili.com/x/space/like/video?vmid=${vmid}&pn=${pn}&ps=${pageSize}`
      : `https://api.bilibili.com/x/space/coin/video?vmid=${vmid}&pn=${pn}&ps=${pageSize}`;

    try {
      const resp = await fetch(url, {
        headers: {
          'Cookie': cookies,
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Referer': `https://space.bilibili.com/${vmid}`,
        }
      });
      const json: any = await resp.json();

      if (json.code !== 0) {
        console.error(`Bilibili API error for ${type} page ${pn}:`, json.message);
        break; 
      }

      const list = type === 'like' ? (json.data?.list || []) : (json.data || []);
      if (list.length === 0) break;

      let newInPage = 0;
      for (const video of list) {
        // 判断视频是否失效 (B站失效视频标题通常包含"已失效"或固定文案)
        const isDeleted = video.title.includes('已失效') || video.title === '视频已失效' ? 1 : 0;

        // 如果是失效视频，我们希望只更新 is_deleted 状态，不覆盖原有的 title 和 pic
        // SQLite 的 ON CONFLICT DO UPDATE 允许使用条件逻辑
        // 我们利用 COALESCE 和 CASE 语句：如果原本已经存了（原记录），且新抓到的是失效视频，则保留原来的标题。
        
        const res = await db.prepare(
          `INSERT INTO video_archive (aid, bvid, title, author, author_mid, pic, pubdate, ctime, desc, source, is_deleted, data)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(aid) DO UPDATE SET
              title = CASE WHEN excluded.is_deleted = 1 THEN video_archive.title ELSE excluded.title END,
              pic = CASE WHEN excluded.is_deleted = 1 THEN video_archive.pic ELSE excluded.pic END,
              desc = CASE WHEN excluded.is_deleted = 1 THEN video_archive.desc ELSE excluded.desc END,
              source = excluded.source,
              updated_at = CURRENT_TIMESTAMP,
              is_deleted = excluded.is_deleted,
              data = CASE WHEN excluded.is_deleted = 1 THEN video_archive.data ELSE excluded.data END`
        ).bind(
          video.aid,
          video.bvid,
          video.title,
          video.owner?.name,
          video.owner?.mid,
          video.pic,
          video.pubdate,
          video.ctime,
          video.desc,
          type,
          isDeleted,
          JSON.stringify(video)
        ).run();

        // If a row was newly inserted, meta.last_row_id might be set, or changes > 0.
        // Wait, SQLite ON CONFLICT UPDATE always results in changes = 1 or more. 
        // We'll just count processed. To truly do diff sync, we could check if aid existed.
        // For simplicity, we just count them.
        newInPage++;
      }

      totalSaved += newInPage;
      
      // 增量同步(非 full) 时，如果某页拿不到20个，说明没数据了，或者可以实现更严格的 early return
      // 目前使用 maxPages = 2 来限制增量同步的范围，避免重复拉取过多历史数据。

    } catch (err) {
      console.error(`Fetch error for ${type} page ${pn}:`, err);
      break;
    }
  }

  return { success: true, totalSaved, type, isFullSync };
}

export default {
  scheduled: async (event: any, env: Bindings, ctx: any) => {
    // 自动任务通常做增量同步 (isFullSync = false)
    ctx.waitUntil(syncAll(env, false));
  },
  fetch: app.fetch,
};
