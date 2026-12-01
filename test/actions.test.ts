// Modelin yanıt içine yazdığı eylem bloklarının akış sırasında doğru ayrıştırılması.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ActionStream, extractActions, innerTag, parseRefs, type ParsedAction } from '../server/ai/actions.ts';

function run(chunks: string[]): { text: string; actions: ParsedAction[]; started: string[] } {
  let text = '';
  const actions: ParsedAction[] = [];
  const started: string[] = [];
  const stream = new ActionStream({
    onText: (t) => (text += t),
    onActionStart: (tag) => started.push(tag),
    onAction: (a) => actions.push(a),
  });
  for (const chunk of chunks) stream.push(chunk);
  stream.end();
  return { text, actions, started };
}

describe('ActionStream', () => {
  test('parça parça gelen bloğu tek eylem olarak çıkarır, çevresindeki metni korur', () => {
    const full = 'İşte görsel:\n<generate_image aspect="4:5" count="2" refs="@yasin">Bir portre</generate_image>\nBitti.';
    // Her karakter ayrı bir parça: en kötü akış.
    const { text, actions, started } = run([...full]);
    assert.deepEqual(started, ['generate_image']);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].tag, 'generate_image');
    assert.deepEqual(actions[0].attrs, { aspect: '4:5', count: '2', refs: '@yasin' });
    assert.equal(actions[0].body, 'Bir portre');
    // Kapanıştan sonraki satır sonu ayrı parça olarak gelirse kalabilir; sohbet metni parçalara bölünüp kırpıldığı için görünmez.
    assert.equal(text.replace(/\n+/g, '\n'), 'İşte görsel:\nBitti.');
  });

  test('sıradan "<" karakteri metin olarak geçer', () => {
    const { text, actions } = run(['3 < 5 ve <b>kalın</b> ', '<gen', 'eric>']);
    assert.equal(actions.length, 0);
    assert.equal(text, '3 < 5 ve <b>kalın</b> <generic>');
  });

  test('yarıda kesilen blok eldeki gövdeyle tamamlanır', () => {
    const { actions } = run(['<generate_video duration="8">Dalgalar', ' ve martılar']);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].body, 'Dalgalar ve martılar');
    assert.equal(actions[0].attrs.duration, '8');
  });

  test('gönderi bloğunun iç etiketleri okunur', () => {
    const [post] = extractActions(
      `<post platform="instagram" generate_image="false"><title>Başlık</title><caption>Metin</caption><image_prompt refs="@acme">Kahve</image_prompt></post>`,
    );
    assert.equal(post.tag, 'post');
    assert.equal(innerTag(post.body, 'title')?.text, 'Başlık');
    assert.equal(innerTag(post.body, 'caption')?.text, 'Metin');
    assert.deepEqual(innerTag(post.body, 'image_prompt'), { attrs: { refs: '@acme' }, text: 'Kahve' });
    assert.equal(innerTag(post.body, 'hashtags'), null);
  });
});

test('parseRefs kimlikleri ve görsel kimliklerini ayırır', () => {
  assert.deepEqual(parseRefs('@yasin, asset:as_123;  @acme asset:as-9'), {
    handles: ['yasin', 'acme'],
    assetIds: ['as_123', 'as-9'],
  });
  assert.deepEqual(parseRefs(undefined), { handles: [], assetIds: [] });
});
