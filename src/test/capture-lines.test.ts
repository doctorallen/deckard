import * as assert from 'assert';

import { parseMarkdown } from '../domain/markdown/parser';
import {
  CaptureInsertion,
  findSameSection,
  formatCaptureLine,
  getCaptureInsertion,
  getDayCaptureInsertion,
  writeCapture,
} from '../domain/capture/captureLines';

/** The content once an insertion is made, as the editor would make it. */
function applyInsertion(content: string, insertion: CaptureInsertion): string {
  const lines = content.split('\n');
  const offset =
    lines
      .slice(0, insertion.line)
      .reduce((total, line) => total + line.length + 1, 0) + insertion.character;
  return content.slice(0, offset) + insertion.text + content.slice(offset);
}

function capture(content: string, heading?: string): { content: string; taskLine: number } {
  const section = heading
    ? parseMarkdown('day.md', content).sections.find((entry) => entry.heading === heading)
    : undefined;
  const insertion = getCaptureInsertion(content, '- [ ] New', section);
  return { content: applyInsertion(content, insertion), taskLine: insertion.taskLine };
}

/** A day's note once a task is added at its top. */
function captureToDay(content: string): { content: string; taskLine: number } {
  const insertion = getDayCaptureInsertion(content, '- [ ] New');
  return { content: applyInsertion(content, insertion), taskLine: insertion.taskLine };
}

suite('Quick capture', () => {
  test('writes a capture as an open task', () => {
    assert.strictEqual(
      formatCaptureLine('  Call Ren #project/atlas '),
      '- [ ] Call Ren #project/atlas',
    );
    assert.strictEqual(formatCaptureLine('- Call Ren'), '- [ ] Call Ren');
    assert.strictEqual(formatCaptureLine('- [x] Called Ren'), '- [x] Called Ren');
  });

  test('adds a task after the last list item, or after a blank line', () => {
    assert.deepStrictEqual(capture('# 2026-09-13\n\n'), {
      content: '# 2026-09-13\n\n- [ ] New\n\n',
      taskLine: 2,
    });
    assert.deepStrictEqual(capture('# D\n\n- [ ] One\n'), {
      content: '# D\n\n- [ ] One\n- [ ] New\n',
      taskLine: 3,
    });
    assert.deepStrictEqual(capture('# D'), { content: '# D\n\n- [ ] New', taskLine: 2 });
    assert.deepStrictEqual(capture('- [ ] One'), {
      content: '- [ ] One\n- [ ] New',
      taskLine: 1,
    });
    assert.deepStrictEqual(capture(''), { content: '- [ ] New\n', taskLine: 0 });
    assert.strictEqual(
      getCaptureInsertion('# D\r\n\r\n', '- [ ] New').text,
      '\r\n- [ ] New\r\n',
      'the note keeps its line endings',
    );
  });

  test("adds a task to a day's note under its title, above every other heading", () => {
    assert.deepStrictEqual(captureToDay('# 2026-12-03\n\n## Atlas sync #project/atlas\n\n- Notes\n'), {
      content: '# 2026-12-03\n\n- [ ] New\n\n## Atlas sync #project/atlas\n\n- Notes\n',
      taskLine: 2,
    });
    assert.deepStrictEqual(
      captureToDay('# D\n\n- [ ] One\n\n## Top three\n\n- [ ] Two\n\n## Sync #atlas\n'),
      { content: '# D\n\n- [ ] One\n- [ ] New\n\n## Top three\n\n- [ ] Two\n\n## Sync #atlas\n', taskLine: 3 },
      "after the title's last list item",
    );
    assert.deepStrictEqual(
      captureToDay('# D\nA plan for the day.\n## Sync #atlas\nText'),
      { content: '# D\nA plan for the day.\n\n- [ ] New\n## Sync #atlas\nText', taskLine: 3 },
      "after a blank line below the title's last text",
    );
    assert.deepStrictEqual(
      captureToDay('# D\n\n```\n## Not a heading\n```\n\n## Sync #atlas\n'),
      { content: '# D\n\n```\n## Not a heading\n```\n\n- [ ] New\n\n## Sync #atlas\n', taskLine: 6 },
      'a heading in a code block ends nothing',
    );
    assert.strictEqual(
      getDayCaptureInsertion('# D\r\n\r\n## Sync\r\n', '- [ ] New').text,
      '\r\n- [ ] New\r\n',
      'the note keeps its line endings',
    );
  });

  test("adds a task to a day's note with no title above its first heading", () => {
    assert.deepStrictEqual(captureToDay('## Sync #atlas\n- Notes\n'), {
      content: '- [ ] New\n\n## Sync #atlas\n- Notes\n',
      taskLine: 0,
    });
    assert.deepStrictEqual(
      captureToDay('---\ntype: day\n---\n\n## Sync #atlas\n'),
      { content: '---\ntype: day\n---\n\n- [ ] New\n\n## Sync #atlas\n', taskLine: 4 },
      'below front matter',
    );
    assert.deepStrictEqual(
      captureToDay('- [ ] One\n\n## Sync #atlas\n'),
      { content: '- [ ] One\n- [ ] New\n\n## Sync #atlas\n', taskLine: 1 },
      'after the list written above it',
    );
  });

  test("adds a task to a day's note with no other heading after its last text", () => {
    assert.deepStrictEqual(captureToDay('# 2026-12-03\n\n'), { content: '# 2026-12-03\n\n- [ ] New\n\n', taskLine: 2 });
    assert.deepStrictEqual(captureToDay('- [ ] One'), { content: '- [ ] One\n- [ ] New', taskLine: 1 });
    assert.deepStrictEqual(captureToDay(''), { content: '- [ ] New\n', taskLine: 0 });
  });

  test('adds a task at the end of a chosen heading', () => {
    const content = '# Day\n## Calls\n- [ ] One\n\n## Later\nText\n';
    assert.deepStrictEqual(capture(content, 'Calls'), {
      content: '# Day\n## Calls\n- [ ] One\n- [ ] New\n\n## Later\nText\n',
      taskLine: 3,
    });
    assert.deepStrictEqual(capture('# Day\n## Calls\n## Later\n', 'Calls'), {
      content: '# Day\n## Calls\n\n- [ ] New\n## Later\n',
      taskLine: 3,
    });
  });

  test('adds under a heading\'s own lines, above a heading nested in it', () => {
    const content = '# Day\n## Next\n- [ ] One\n### Later\n- [ ] Deep\n';
    const next = parseMarkdown('day.md', content).sections.find((entry) => entry.heading === 'Next')!;
    const insertion = getCaptureInsertion(content, '- [ ] New', {
      startLine: next.startLine,
      endLine: next.bodyEndLine,
    });
    assert.strictEqual(
      applyInsertion(content, insertion),
      '# Day\n## Next\n- [ ] One\n- [ ] New\n### Later\n- [ ] Deep\n',
    );
  });

  test('finds the chosen heading again in the note as it is now', () => {
    const saved = parseMarkdown('day.md', '# Day\n## Calls\nA\n## Calls\nB\n').sections;
    const live = parseMarkdown('day.md', '# Day\n## Intro\n## Calls\nA\n## Calls\nB\n').sections;
    const chosen = saved.filter((section) => section.heading === 'Calls')[1];

    const found = findSameSection(saved, chosen, live);
    assert.strictEqual(found?.heading, 'Calls');
    assert.strictEqual(found?.startLine, 5, 'the second Calls, moved down a line');
    assert.strictEqual(
      findSameSection(saved, chosen, parseMarkdown('day.md', '# Day\n## Calls\nA\n').sections),
      undefined,
      'a heading that is gone is not guessed',
    );
  });

  test('finds the chosen heading when the index has read the note again since', () => {
    const before = parseMarkdown('day.md', '# Day\n## Calls\nA\n## Calls\nB\n').sections;
    const now = '# Day\nAdded.\n## Calls\nA\n## Calls\nB\n';
    const saved = parseMarkdown('day.md', now).sections;
    const chosen = before.filter((section) => section.heading === 'Calls')[1];

    assert.strictEqual(findSameSection(saved, chosen, saved)?.startLine, 5, 'the Calls with the same lines under it');
    const edited = parseMarkdown('day.md', '# Day\nAdded.\n## Calls\nA, and more\n## Calls\nB\n').sections;
    const first = before.filter((section) => section.heading === 'Calls')[0];
    assert.strictEqual(findSameSection(saved, first, edited)?.startLine, 3, 'failing that, the Calls nearest where it was chosen');
    const once = parseMarkdown('day.md', '# Day\nAdded.\n## Calls\nA\n').sections;
    assert.strictEqual(findSameSection(once, chosen, once)?.startLine, 3, 'the only Calls');
    const renamed = parseMarkdown('day.md', '# Day\nAdded.\n## Phone\nA\n').sections;
    assert.strictEqual(findSameSection(renamed, chosen, renamed), undefined, 'a heading that is gone is not guessed');
  });


  test('writes a capture as a task read on its day, as typed, or as a note line', () => {
    // Friday 2026-09-25, noon.
    const options = { format: 'emoji' as const, now: new Date(2026, 8, 25, 12).getTime(), dateOptions: {} };
    assert.strictEqual(writeCapture('Call Ren tomorrow p1', options), '- [ ] Call Ren 🔺 📅 2026-09-26');
    assert.strictEqual(
      writeCapture('Call Ren tomorrow', { ...options, format: 'dataview' }),
      '- [ ] Call Ren [due:: 2026-09-26]',
    );
    assert.strictEqual(writeCapture('Call Ren tomorrow', { ...options, literal: true }), '- [ ] Call Ren tomorrow');
    assert.strictEqual(writeCapture('- [ ] Call Ren tomorrow', { ...options, asNote: true }), '- Call Ren tomorrow');
  });
});
