import fs from 'node:fs';
import path from 'node:path';
import { log, sleep } from './util.js';

/* Buffer API (GraphQL) with a personal API key.
   The key needs these scopes: posts:read, posts:write, account:read, assets:read, assets:write. */
export class BufferClient {
  constructor(key, env = {}) {
    this.key = key;
    this.api = env.BUFFER_API_URL || 'https://api.buffer.com';
    this.uploads = env.BUFFER_UPLOAD_URL || 'https://uploads.buffer.com/uploads';
  }

  async gql(query, variables = {}) {
    const res = await fetch(this.api, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables })
    });
    const txt = await res.text();
    let j; try { j = JSON.parse(txt); } catch { throw new Error(`Buffer API ${res.status}: ${txt.slice(0, 300)}`); }
    if (!res.ok || j.errors?.length) throw new Error(`Buffer API ${res.status}: ${(j.errors || []).map(e => e.message).join('; ') || txt.slice(0, 300)}`);
    return j.data;
  }

  /* Finds the organization and the TikTok channel (or the channel named in BUFFER_CHANNEL_ID). */
  async target(channelId) {
    const a = await this.gql('query { account { organizations { id } } }');
    const orgs = a.account.organizations.map(o => o.id);
    for (const organizationId of orgs) {
      const c = await this.gql(`query($input: ChannelsInput!) { channels(input: $input) { id service name displayName descriptor isDisconnected isLocked isQueuePaused } }`, { input: { organizationId } });
      const ch = c.channels.find(x => channelId ? x.id === channelId : x.service === 'tiktok');
      if (ch) return { organizationId, channel: ch };
    }
    throw new Error(channelId ? `Buffer channel ${channelId} not found` : 'No TikTok channel is connected in Buffer');
  }

  /* Uploads one image file (single-request tus upload) and returns its asset id.
     Uploads are spaced out to stay under Buffer's 30 uploads per minute. */
  async upload(file, organizationId) {
    const wait = (this.lastUpload || 0) + 2100 - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastUpload = Date.now();
    const buf = fs.readFileSync(file);
    const b64 = s => Buffer.from(String(s)).toString('base64');
    for (let attempt = 1; attempt <= 3; attempt++) {
      const res = await fetch(this.uploads, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.key}`,
          'Tus-Resumable': '1.0.0',
          'Content-Type': 'application/offset+octet-stream',
          'Upload-Length': String(buf.length),
          'Upload-Metadata': `filename ${b64(path.basename(file))},organizationId ${b64(organizationId)}`
        },
        body: buf
      });
      if (res.status === 429 && attempt < 3) { await sleep(1000 * Number(res.headers.get('retry-after') || 20)); continue; }
      const txt = await res.text();
      if (!res.ok) throw new Error(`Buffer upload ${res.status}: ${txt.slice(0, 300)}`);
      let j = {}; try { j = JSON.parse(txt); } catch { /* some servers answer 201 with an empty body */ }
      const asset = j.asset || j.data || j;
      if (!asset.id) throw new Error(`Buffer upload gave no asset id: ${txt.slice(0, 300)}`);
      if (asset.status && asset.status !== 'ready') await sleep(4000);
      if (asset.status === 'failed') throw new Error(`Buffer could not process ${path.basename(file)}`);
      return asset.id;
    }
  }

  /* What happened to a post: scheduled, sent or error (with Buffer's message). */
  async postStatus(id) {
    const d = await this.gql(`query($input: PostInput!) { post(input: $input) { id status sentAt externalLink error { message } } }`, { input: { id } });
    return d.post;
  }

  /* Videos are processed by Buffer after the upload; a post can only use them once they are ready. */
  async waitReady(organizationId, id, maxWait = 8 * 60 * 1000) {
    const t0 = Date.now();
    for (let wait = 5000; ; wait = Math.min(wait * 2, 60000)) {
      await sleep(wait);
      let d;
      try { d = await this.gql(`query Assets($input: AssetsInput!) { assets(input: $input) { edges { node { id status type } } } }`, { input: { organizationId, ids: [id] } }); }
      catch (e) { log(`  could not read the video status (${e.message}); waiting a minute and trying the post anyway`); await sleep(60000); return; }
      const node = d.assets?.edges?.[0]?.node;
      if (node?.status === 'ready') return;
      if (node?.status === 'failed') throw new Error('Buffer could not process the video');
      if (Date.now() - t0 > maxWait) throw new Error(`Buffer video still ${node?.status || 'unknown'} after ${Math.round(maxWait / 60000)} minutes`);
    }
  }

  /* Deletes a post that is still waiting in Buffer. */
  async deletePost(id) {
    const d = await this.gql(`mutation DeletePost($input: DeletePostInput!) {
      deletePost(input: $input) { __typename ... on DeletePostSuccess { id } }
    }`, { input: { id } });
    if (d.deletePost?.__typename !== 'DeletePostSuccess') throw new Error(`Buffer did not delete it (${d.deletePost?.__typename})`);
  }

  /* Moves a waiting post to a new time. */
  async reschedule(id, dueAt) {
    const d = await this.gql(`mutation EditPost($input: EditPostInput!) {
      editPost(input: $input) {
        __typename
        ... on PostActionSuccess { post { id } }
        ... on MutationError { message }
      }
    }`, { input: { id, dueAt, mode: 'customScheduled' } });
    const r = d.editPost;
    if (!r?.post?.id) throw new Error(`Buffer did not move it (${r?.__typename}): ${r?.message || 'no reason given'}`);
  }

  /* Schedules a TikTok photo post (carousel), or a video post (slideshow), at an exact time. */
  async schedule({ channelId, text, title, dueAt, assetIds, video = false }) {
    const q = `mutation CreatePost($input: CreatePostInput!) {
      createPost(input: $input) {
        __typename
        ... on PostActionSuccess { post { id } }
        ... on MutationError { message }
      }
    }`;
    const input = {
      channelId, text, dueAt,
      schedulingType: 'automatic', mode: 'customScheduled',
      assets: video ? [{ video: { id: assetIds[0], metadata: { thumbnailOffset: 0 } } }] : assetIds.map(id => ({ image: { id } })),
      ...(video ? {} : { metadata: { tiktok: { title } } }),
      source: 'fajr-frames'
    };
    const d = await this.gql(q, { input });
    const r = d.createPost;
    if (!r?.post?.id) throw new Error(`Buffer refused the post (${r?.__typename}): ${r?.message || 'no reason given'}`);
    log(`  scheduled in Buffer: post ${r.post.id} at ${dueAt}`);
    return r.post.id;
  }
}
