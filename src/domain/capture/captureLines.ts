import { readCaptureText } from '../markdown/captureWords';
import { DatePhraseOptions } from '../markdown/dates';
import { findFrontmatterEnd } from '../markdown/frontmatter';
import {
  findFencedLines,
  isTaskLineOf,
  readHeading,
  STATUS_CHARACTER,
  STATUS_MARKS,
  TaskLineShape,
} from '../markdown/lineShapes';
import { Section } from '../model';
import { TaskMetadataFormat } from '../markdown/taskFields';

/**
 * How typed words are written as a task, and where in a note a new line
 * goes. Pure, so Add Task, Find's Add row, and Home's Quick add place a line
 * alike and write the same one, and a test can pin every rule.
 */

/** Where a captured line is inserted, and the line the task ends up on. */
export interface CaptureInsertion {
  line: number;
  character: number;
  text: string;
  /** The zero-based line of the added task once the text is inserted. */
  taskLine: number;
}

/**
 * How a capture is read: the task metadata format and the day and date
 * rules its last words are read with, the moment they are read at, and
 * whether it is kept as typed or written as a plain note line.
 */
export interface CaptureLineOptions {
  format: TaskMetadataFormat;
  now: number;
  dateOptions: DatePhraseOptions;
  /** The words kept as typed, with no date or priority read from them. */
  literal?: boolean;
  /** A plain list item rather than a task. */
  asNote?: boolean;
}

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;

/** A list item's bullet and, if it has one, its box, which a note line is written without. */
const LEADING_BULLET_AND_BOX = new RegExp(String.raw`^[-*+][ \t]+(?:\[${STATUS_CHARACTER}\][ \t]+)?`);

/** A task written as Deckard writes one: no indent, and one space either side of the box. */
const WRITTEN_TASK: TaskLineShape = { indent: 'none', bulletGap: 'one-space', marks: STATUS_MARKS, after: 'one-space' };

/**
 * The line a capture is written as: a note line, the task as typed, or the
 * task with the date, priority, and repeat rule its last words name, read
 * on the day `options.now` falls on.
 */
export function writeCapture(text: string, options: CaptureLineOptions): string {
  if (options.asNote === true) {
    return formatNoteLine(text);
  }
  const line = formatCaptureLine(text);
  return options.literal === true
    ? line
    : readCaptureText(line, options.format, options.now, options.dateOptions).line;
}

/** Writes a capture as a plain list item, for an idea that is not a to-do. */
export function formatNoteLine(text: string): string {
  return `- ${text.trim().replace(LEADING_BULLET_AND_BOX, '')}`;
}

/** Writes a capture as an open task, unless it is already written as a task. */
export function formatCaptureLine(text: string): string {
  const trimmed = text.trim();
  return isTaskLineOf(trimmed, WRITTEN_TASK)
    ? trimmed
    : `- [ ] ${trimmed.replace(/^[-*+]\s+/, '')}`;
}

/**
 * Places a captured line after the last list item in the note or section, or
 * after a blank line below its last text. A section's lines are one-based.
 */
export function getCaptureInsertion(
  content: string,
  line: string,
  section?: Pick<Section, 'startLine' | 'endLine'>,
): CaptureInsertion {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);
  const first = section ? section.startLine - 1 : 0;
  let end = section
    ? Math.min(section.endLine, lines.length) - 1
    : lines.length - 1;
  while (end >= first && lines[end].trim() === '') {
    end -= 1;
  }
  if (end < first) {
    return { line: 0, character: 0, text: `${line}${eol}`, taskLine: 0 };
  }

  const gap = LIST_ITEM.test(lines[end]) ? '' : eol;
  const taskLine = end + (gap ? 2 : 1);
  if (end + 1 < lines.length) {
    return { line: end + 1, character: 0, text: `${gap}${line}${eol}`, taskLine };
  }
  // The last text ends the file without a line break.
  return {
    line: end,
    character: lines[end].length,
    text: `${eol}${gap}${line}`,
    taskLine,
  };
}

/**
 * Where in a note a captured line goes: under a section's own lines, at the
 * top of a day's note ({@link getDayCaptureInsertion}), or, with neither,
 * after the note's last list item or text.
 */
export type CapturePlace = Pick<Section, 'startLine' | 'endLine'> | 'day';

/** Places a captured line in a note as `place` says. */
export function placeCapture(content: string, line: string, place?: CapturePlace): CaptureInsertion {
  return place === 'day' ? getDayCaptureInsertion(content, line) : getCaptureInsertion(content, line, place);
}

/**
 * Places a captured line at the top of a day's note: after the last list
 * item or text of its title's own lines, above every other heading, so the
 * task takes no tags from a heading written later in the day. In a note
 * whose first heading is no title, above that heading, below any front
 * matter; in one with no heading, after its last list item or text.
 */
export function getDayCaptureInsertion(content: string, line: string): CaptureInsertion {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);
  const frontmatterEnd = findFrontmatterEnd(lines) ?? -1;
  const fenced = findFencedLines(lines);
  const headings = lines.flatMap((text, at) => {
    const heading = at > frontmatterEnd && !fenced.has(at) ? readHeading(text) : undefined;
    return heading ? [{ line: at, level: heading.level }] : [];
  });
  const titled = headings[0]?.level === 1;
  const next = titled ? headings[1] : headings[0];
  if (!next) {
    return getCaptureInsertion(content, line);
  }
  const first = titled ? headings[0].line : frontmatterEnd + 1;
  if (lines.slice(first, next.line).some((text) => text.trim() !== '')) {
    return getCaptureInsertion(content, line, { startLine: first + 1, endLine: next.line });
  }
  // Nothing is written above the first heading: the task goes there, a blank line below it.
  return { line: next.line, character: 0, text: `${line}${eol}${eol}`, taskLine: next.line };
}

/**
 * Finds the heading chosen from the index in the note as it is now, by its
 * text, its level, and how many headings like it come before it in the
 * index's sections, `saved`. Undefined when the note no longer holds a
 * heading of that text and level.
 *
 * The index may have read the note again since the heading was chosen, so
 * `saved` no longer holds it when a line above it moved. Then which of its
 * like it was is not known, and of the headings like it in the note now,
 * the one with the same lines under it is taken, or failing that the one
 * nearest the line it was chosen at: the only one, for a heading whose
 * text the note does not repeat.
 */
export function findSameSection(
  saved: readonly Section[],
  chosen: Section,
  live: readonly Section[],
): Section | undefined {
  const same = (section: Section) =>
    !section.isInline &&
    section.heading === chosen.heading &&
    section.headingLevel === chosen.headingLevel;
  const candidates = live.filter(same);
  const occurrence = saved
    .filter(same)
    .findIndex((section) => section.id === chosen.id);
  if (occurrence >= 0) {
    return candidates[occurrence];
  }
  const rank = (section: Section) => [
    section.bodyContent === chosen.bodyContent ? 0 : 1,
    Math.abs(section.startLine - chosen.startLine),
  ];
  return candidates.reduce<Section | undefined>((best, section) => {
    if (!best) {
      return section;
    }
    const [bestBody, bestDistance] = rank(best);
    const [body, distance] = rank(section);
    return body < bestBody || (body === bestBody && distance < bestDistance) ? section : best;
  }, undefined);
}
