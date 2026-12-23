import type { ManualGroup } from '../types.ts'

/**
 * Curated reading groups over the bundled `era_reference` snapshot (404 entries).
 *
 * `queries` are passed to `searchReference` / `era_reference` by the guide UI
 * and tests verify that each query still hits at least one entry.
 */
export const GUIDE_MANUAL_GROUPS: readonly ManualGroup[] = [
  {
    id: 'manual-start',
    title: '入门必读：输出、分歧与变量声明',
    whatYouLearn: '先搞清最常用的输出指令、条件分歧，以及函数头的变量声明怎么写、容量怎么调。',
    queries: ['PRINT', 'PRINTFORM', 'IF', 'SELECTCASE', '#DIM', '#LOCALSIZE'],
    articleId: 'erabasic-basics',
  },
  {
    id: 'manual-flow',
    title: '流程与函数：调用、返回与动态调用',
    whatYouLearn: '理解 CALL / JUMP / GOTO 的区别、RETURN 何时返回，以及函数声明与动态调用（CALLFORM）的注意点。',
    queries: ['CALL', 'JUMP', 'GOTO', 'RETURN', '#FUNCTION', 'CALLFORM'],
    articleId: 'symbols-and-refs',
  },
  {
    id: 'manual-output',
    title: '文本与画面：颜色、角色名、等待与输入',
    whatYouLearn: '写口上时经常配合输出使用的指令：改色与复位、角色名、等待按键、读取输入。',
    queries: ['SETCOLOR', 'RESETCOLOR', 'CALLNAME', 'WAIT', 'INPUT'],
    articleId: 'kojo-text-output',
  },
  {
    id: 'manual-advanced',
    title: '进阶专题：存档、数组与随机',
    whatYouLearn: '了解存档读写、数组排序与随机数的常用指令，遇到时再查细节即可。',
    queries: ['SAVEDATA', 'LOADDATA', 'ARRAYMSORT', 'RANDOMIZE', '[SKIPSTART]'],
    articleId: 'edit-workflow',
  },
]