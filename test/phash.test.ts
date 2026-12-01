import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { dHash, distance, informative, parseHash } from '../server/media/phash.ts';

/** Yatay ve dikey geçişli, köşesinde bir daire olan deneme görseli. */
async function scene(width: number, height: number, flip = false): Promise<Buffer> {
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const u = flip ? 1 - x / width : x / width;
      const inCircle = (u - 0.7) ** 2 + (y / height - 0.3) ** 2 < 0.03;
      pixels[i] = inCircle ? 240 : Math.round(255 * u);
      pixels[i + 1] = inCircle ? 230 : Math.round(200 * (y / height));
      pixels[i + 2] = inCircle ? 40 : 120;
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
}

test('yeniden boyutlanmış ve yeniden sıkıştırılmış kopya birkaç bit içinde kalır', async () => {
  const original = parseHash((await dHash(await scene(800, 600)))!);
  const copy = parseHash((await dHash(await sharp(await scene(800, 600)).resize(320, 240).jpeg({ quality: 55 }).toBuffer()))!);
  const other = parseHash((await dHash(await scene(800, 600, true)))!);
  assert.ok(distance(original, copy) <= 5, `kopya uzaklığı ${distance(original, copy)}`);
  assert.ok(distance(original, other) > 14, `farklı görsel uzaklığı ${distance(original, other)}`);
  assert.ok(informative(original));
});

test('düz renkli görsel karşılaştırmaya alınmaz; bozuk veri null döner', async () => {
  const flat = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#336699' } }).png().toBuffer();
  assert.equal(informative(parseHash((await dHash(flat))!)), false);
  assert.equal(await dHash(Buffer.from('görsel değil')), null);
});
