#!/usr/bin/env node
/**
 * /devflow:help: the devflow commands, what each does, the usual order, and where this project stands (the board's
 * current and next card, NEXT.md, review). Written by a script so the answer costs few tokens.
 *
 *   node help.mjs [--target <dir>] [--lang en|ar-eg] [--no-board]
 *
 * Language: --lang, else the project's replyLanguage, else defaultReplyLanguage in ~/.claude/devflow.json, else en.
 * The board's own lines stay in the project's replyLanguage (build-board.mjs has no override); a note says so.
 * Only reads. Node 18+, no packages.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { KIT_VERSION } from './kit-tools.mjs';
import { policyOf } from './review-policy.mjs';
import { readDefaults } from './user-settings.mjs';

const argv = process.argv.slice(2);
const val = (n) => { const i = argv.indexOf(`--${n}`); return i === -1 ? undefined : argv[i + 1]; };
const target = resolve(val('target') ?? '.');
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const cfg = readJson(join(target, '.project', 'config.json'));
let defaults = {};
try { defaults = readDefaults().data; } catch { defaults = {}; }
const lang = [val('lang'), cfg?.replyLanguage, defaults.defaultReplyLanguage].find((l) => ['en', 'ar-eg'].includes(l)) ?? 'en';

// [command, English, Egyptian Arabic]
const GROUPS = [
  ['Every day', 'الشغل اليومي', [
    ['request <text>', 'record a new feature, change or bug: an ID in docs/requirements.md and its card', 'طلب جديد (feature أو تعديل أو bug): ID في docs/requirements.md وكارت على الـ board'],
    ['card new|start|done', 'internal cards; start = in-progress + branch, done = [done] log + status review', 'كروت الشغل الداخلي؛ start = in-progress وbranch، وdone = سطر [done] والكارت يروح review'],
    ['decision <text>', 'record a decision as an ADR in docs/adr/', 'تسجيل قرار كـ ADR في docs/adr/'],
    ['question ask|answer', 'a client question in docs/questions.md (client module); the card waits in clarify', 'سؤال للعميل في docs/questions.md (client module)، والكارت يستنى في clarify'],
    ['pr open|status|merge', 'the pull request of a card: checks, description, open, merge after approval', 'الـ pull request بتاع الكارت: checks ووصف وفتح، والـ merge بعد موافقتك'],
    ['review <cards>', 'send the work to the read-only reviewer, then triage <N> the findings', 'يبعت الشغل للـ reviewer (بيقرا بس)، وبعدين triage <N> للملاحظات'],
    ['summary', 'end-of-task summary: what changed, where, how to test, what waits on you', 'ملخص آخر المهمة: اتغيّر إيه وفين وإزاي تجرّب وإيه اللي مستنيك'],
    ['handoff', 'end of session: rewrites NEXT.md, moves finished items to docs/history; then /clear', 'آخر الـ session: يكتب NEXT.md من جديد وينقل اللي خلص لـ docs/history؛ وبعدها /clear'],
  ]],
  ['Setup and upkeep (you type these)', 'الإعداد والصيانة (بتكتبها إنت)', [
    ['kickoff', 'start a new project: CLAUDE.md, docs, board, tools', 'بداية مشروع جديد: CLAUDE.md وdocs والـ board والـ tools'],
    ['update', 'bring the project\'s kit tools up to the installed plugin (dry run first)', 'تحديث أدوات المشروع لنسخة الـ plugin المتركّبة (dry run الأول)'],
    ['doctor', 'check the machine and the project; names the fix for each problem; changes nothing', 'فحص الجهاز والمشروع، وجنب كل مشكلة الأمر اللي يصلّحها، من غير ما يغيّر حاجة'],
    ['slim', 'shrink an oversized CLAUDE.md / NEXT.md / MEMORY.md, nothing lost (backup + check)', 'تصغير CLAUDE.md أو NEXT.md أو MEMORY.md الكبير من غير ما سطر يضيع (backup وفحص)'],
    ['review-settings', 'review on/off, required/optional, tool and model (--global: new projects)', 'الـ review شغال ولا لأ، required ولا optional، والأداة والموديل (--global للمشاريع الجديدة)'],
    ['machine-setup', 'machine settings that cut usage: subagent model, compact window, effort default, plugins', 'إعدادات الجهاز اللي بتقلّل الاستهلاك: موديل الـ subagents والـ compact window ومستوى الـ effort والـ plugins'],
    ['set-language ar-eg|en', 'reply language of the project (--global: new projects)', 'لغة الردود في المشروع (--global للمشاريع الجديدة)'],
    ['release [version]', 'version, CHANGELOG section and tag', 'نسخة جديدة: رقم وقسم في CHANGELOG وtag'],
    ['help', 'this list and where the project stands', 'القائمة دي، والمشروع واقف فين'],
  ]],
  ['Optional (you type it)', 'اختياري (بتكتبه إنت)', [
    ['autopilot plan|start|status|stop', 'unattended run over approved cards: a fresh background session per step; you answer from the Claude app', 'تشغيل من غير ما تقعد على الجهاز لكروت إنت وافقت عليها: session جديدة في الخلفية لكل خطوة، وإنت بترد من تطبيق Claude'],
  ]],
  ['Automatic', 'بيشتغلوا لوحدهم', [
    ['deep', 'Claude raises the effort to xhigh for a hard task (this turn only)', 'Claude بيرفع الـ effort لـ xhigh في المهمة الصعبة (الـ turn ده بس)'],
    ['quick', 'Claude lowers the effort to low for a small task (this turn only)', 'Claude بينزّل الـ effort لـ low في المهمة البسيطة (الـ turn ده بس)'],
    ['(session start)', 'one warning line when CLAUDE.md is too big, settings are missing, or a hand-off was skipped', 'سطر تنبيه لو CLAUDE.md كبير، أو إعدادات ناقصة، أو الـ handoff اتنسى'],
  ]],
];

const T = {
  en: {
    title: `devflow ${KIT_VERSION}: commands (type /devflow:<command>)`,
    now: 'Where this project stands',
    noProject: 'This folder is not a devflow project: start one with /devflow:kickoff.',
    noNext: 'NEXT.md is missing: /devflow:handoff writes it.',
    next: 'NEXT.md: read it at the start of each session.',
    review: (p, t) => `Review: ${p} · ${t}`,
    order: 'Usual order: request → card start → work → card done → pr open → review → pr merge → handoff, then /clear (one card, one conversation). Release: release.',
    clear: 'Claude cannot run /clear or open a new conversation: you do it after /devflow:handoff.',
    boardLang: (l) => `(board lines below are in the project's reply language, ${l})`,
  },
  'ar-eg': {
    title: `devflow ${KIT_VERSION}: الأوامر (اكتب /devflow:<الأمر>)`,
    now: 'المشروع واقف فين',
    noProject: 'الفولدر ده مش مشروع devflow: ابدأ بـ /devflow:kickoff.',
    noNext: 'مفيش NEXT.md: /devflow:handoff بيكتبه.',
    next: 'NEXT.md: اقراه أول كل session.',
    review: (p, t) => `الـ review: ${p} · ${t}`,
    order: 'الترتيب المعتاد: request ← card start ← الشغل ← card done ← pr open ← review ← pr merge ← handoff، وبعدين /clear (كارت واحد = محادثة واحدة). النسخة: release.',
    clear: 'Claude ما يقدرش يعمل /clear ولا يفتح محادثة جديدة: إنت بتعملها بعد /devflow:handoff.',
    boardLang: (l) => `(سطور الـ board اللي تحت بلغة المشروع، ${l})`,
  },
}[lang];

const out = [T.title, ''];
if (cfg) {
  out.push(`${T.now}:`);
  const board = join(target, 'tools', 'board', 'build-board.mjs');
  if (existsSync(board) && !argv.includes('--no-board')) {
    const r = spawnSync(process.execPath, [board, '--check'], { cwd: target, encoding: 'utf8', timeout: 30000 });
    // Line 1 says "check only"; the warning list stays out (doctor shows it).
    const lines = (r.stdout ?? '').split(/\r?\n/).slice(1).filter((l) => l.trim() && !l.startsWith('  - '));
    // The board writes in the project's replyLanguage (as build-board.mjs reads it); --lang does not reach it.
    const boardLang = String(cfg.replyLanguage ?? 'en').toLowerCase();
    if (lines.length && (['en', 'ar-eg'].includes(boardLang) ? boardLang : 'en') !== lang) out.push(`  ${T.boardLang(boardLang)}`);
    for (const l of lines) out.push(`  ${l.trim()}`);
  }
  out.push(`  ${existsSync(join(target, 'NEXT.md')) ? T.next : T.noNext}`);
  out.push(`  ${T.review(policyOf(cfg.reviewer ?? {}), cfg.reviewer?.tool ?? 'codex')}`);
  out.push('');
} else out.push(T.noProject, '');

const i = lang === 'en' ? 1 : 2;
for (const [en, ar, cmds] of GROUPS) {
  out.push(`${lang === 'en' ? en : ar}:`);
  const w = Math.max(...cmds.map((c) => c[0].length));
  for (const c of cmds) out.push(`  ${c[0].padEnd(w)}  ${c[i]}`);
  out.push('');
}
out.push(T.order, T.clear);
console.log(out.join('\n'));
