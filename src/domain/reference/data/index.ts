// 上游离线文档快照；发布前仅清理失效的本机绝对路径链接。
import type { ReferenceEntry } from '../types.ts';
import { ENTRIES_PART_01 } from './part-01.ts';
import { ENTRIES_PART_02 } from './part-02.ts';
import { ENTRIES_PART_03 } from './part-03.ts';
import { ENTRIES_PART_04 } from './part-04.ts';
import { ENTRIES_PART_05 } from './part-05.ts';
import { ENTRIES_PART_06 } from './part-06.ts';
import { ENTRIES_PART_07 } from './part-07.ts';
import { ENTRIES_PART_08 } from './part-08.ts';
import { ENTRIES_PART_09 } from './part-09.ts';
import { ENTRIES_PART_10 } from './part-10.ts';
import { ENTRIES_PART_11 } from './part-11.ts';

/** 上游版本（commit sha），改数据后必须一并更新。
 *  2027-01-01 增量同步：新增 AUDIO_* 6 条，更新 VARSET / THROW / Emuera/system_flow /
 *  Emuera/HTML_PRINT#DIV / tutorial/html-syntax；其余条目仍为 41451be6（2026-10-27）快照。 */
export const REFERENCE_SOURCE_SHA = 'ab05a9852c744b5632c2c25058ea6e11f9465b7d';

/** 抓取时间（ISO） */
export const REFERENCE_FETCHED_AT = '2027-01-01T05:09:00.000Z';

/** 全部指令条目，按 id 排序 */
export const REFERENCE_ENTRIES: readonly ReferenceEntry[] = [
	...ENTRIES_PART_01,
	...ENTRIES_PART_02,
	...ENTRIES_PART_03,
	...ENTRIES_PART_04,
	...ENTRIES_PART_05,
	...ENTRIES_PART_06,
	...ENTRIES_PART_07,
	...ENTRIES_PART_08,
	...ENTRIES_PART_09,
	...ENTRIES_PART_10,
	...ENTRIES_PART_11,
];

/** 条目数（Reference 页 + Emuera 规格页切段 + tutorial 页） */
export const REFERENCE_ENTRY_COUNT = 410;

/** 可检索的名字总数（一个页可能覆盖多个名字，如 SETCOLOR / RESETCOLOR） */
export const REFERENCE_NAME_COUNT = 740;

