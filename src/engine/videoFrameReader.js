import { ALL_FORMATS, BlobSource, CanvasSink, Input, UrlSource } from 'mediabunny';

const TIME_EPSILON = 1e-6;
const MAX_FORWARD_DECODE_SECONDS = 2;
const CANVAS_POOL_SIZE = 4;

async function openVideoTrack(asset) {
  const source = asset.file instanceof Blob ? new BlobSource(asset.file) : new UrlSource(asset.url);
  const input = new Input({ source, formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('No decodable video track');
    return { input, track, firstTimestamp: await track.getFirstTimestamp() };
  } catch (e) {
    input.dispose();
    throw e;
  }
}

export class VideoFrameReader {
  constructor(asset) {
    this.assetUrl = asset.url;
    this.opened = openVideoTrack(asset).then((opened) => {
      this.input = opened.input;
      this.sink = new CanvasSink(opened.track, { poolSize: CANVAS_POOL_SIZE });
      this.firstTimestamp = opened.firstTimestamp;
    });
    this.iterator = null;
    this.current = null;
    this.next = null;
  }

  async restart(time) {
    await this.closeIterator();
    this.iterator = this.sink.canvases(time);
    this.current = null;
    this.next = (await this.iterator.next()).value || null;
  }

  needsRestart(time) {
    if (!this.iterator) return true;
    if (this.current && time < this.current.timestamp - TIME_EPSILON) return true;
    return !!this.next && time - this.next.timestamp > MAX_FORWARD_DECODE_SECONDS;
  }

  async frameAt(time) {
    await this.opened;
    const target = Math.max(time, this.firstTimestamp);
    if (this.needsRestart(target)) await this.restart(target);
    while (this.next && (!this.current || this.next.timestamp <= target + TIME_EPSILON)) {
      this.current = this.next;
      this.next = (await this.iterator.next()).value || null;
    }
    return this.current?.canvas || null;
  }

  async closeIterator() {
    const iterator = this.iterator;
    this.iterator = null;
    if (iterator) await iterator.return().catch(() => {});
  }

  dispose() {
    this.closeIterator();
    this.input?.dispose();
    this.input = null;
  }
}
