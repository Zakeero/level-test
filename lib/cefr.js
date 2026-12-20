// CEFR AI Speaking — O'zbekiston milliy sertifikati (Multilevel) gapirish bo'limi formatida.
// Tuzilma: Part 1.1 (3 ta shaxsiy savol) → Part 1.2 (2 ta rasmli savol) → Part 2 (rasm + 3 savol) → Part 3 (for/against).
// Baholash: 0–75 ball, daraja milliy shkala bo'yicha: C1 65–75, B2 51–64, B1 38–50, 38 dan past — B1 dan past.
const crypto = require('crypto');
const { gemini, KEY, MODEL, normCode, AUDIO_MIMES } = require('./speaking');

// Standart vaqtlar (soniya): prep — tayyorlanish, speak — gapirish
const TIMINGS = {
  '1.1': { prep: 5, speak: 30 },
  '1.2': { prep: 5, speak: 30 },
  '2': { prep: 60, speak: 120 },
  '3': { prep: 60, speak: 120 },
};
const COUNTS = { p11: 3, p12: 2 };     // Part 1.1 savollari soni, Part 1.2 dagi savollar soni

const TEXTS = {
  part1: 'Part 1. In this part, I\'m going to ask you three short questions about yourself and your interests. And then, you will see some photos and answer some questions about them. You will have 30 seconds to reply to each question. Begin speaking when you hear this sound.',
  part2: 'Part 2. In this part, I\'m going to show you a picture and ask you three questions. You will have one minute to think about your answers before you start speaking. You will have two minutes to answer all three questions. Begin speaking when you hear this sound.',
  part3: 'Part 3. In this part, you are going to speak on a topic for two minutes. You can see the topic on the screen and two lists of points, for and against, related to the topic. Choose two items from each list and give a balanced argument to represent both sides of the topic. You have one minute to prepare your argument. You will then have two minutes to speak. Begin speaking when you hear this sound.',
  closing: 'Thank you. That is the end of the speaking test.',
};

const PARTS = ['1.1', '1.2', '2', '3'];
const lines = (v) => String(v || '').split('\n').map((s) => s.trim()).filter(Boolean);

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS cefr_items (
    id SERIAL PRIMARY KEY,
    part TEXT NOT NULL,                    -- '1.1' | '1.2' | '2' | '3'
    title TEXT NOT NULL,                   -- 1.1: savol; 1.2/2: mavzu; 3: muhokama mavzusi
    questions TEXT NOT NULL DEFAULT '',    -- 1.2 va 2 uchun savollar (har qatorda bittadan)
    images TEXT NOT NULL DEFAULT '',       -- rasm havolalari (har qatorda bittadan)
    caption TEXT NOT NULL DEFAULT '',      -- rasm yuklanmagan bo'lsa ko'rsatiladigan tavsif
    pros TEXT NOT NULL DEFAULT '',         -- 3 uchun "for" bandlari
    cons TEXT NOT NULL DEFAULT '',         -- 3 uchun "against" bandlari
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS cefr_sessions (
    id TEXT PRIMARY KEY,
    student_name TEXT NOT NULL,
    phone TEXT DEFAULT '',
    teacher TEXT DEFAULT '',
    group_name TEXT DEFAULT '',
    teacher_id INT,
    group_id INT,
    student_type TEXT NOT NULL DEFAULT 'registon',
    code TEXT NOT NULL DEFAULT '',
    plan TEXT NOT NULL,
    started_at BIGINT NOT NULL,
    finished_at BIGINT,
    result TEXT,
    score INT,
    level TEXT DEFAULT '',
    model TEXT DEFAULT '',
    teacher_score INT,
    teacher_note TEXT DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS cefr_answers (
    id SERIAL PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES cefr_sessions(id) ON DELETE CASCADE,
    idx INT NOT NULL,
    part TEXT NOT NULL,
    question TEXT NOT NULL,
    audio_url TEXT DEFAULT '',
    duration_sec INT DEFAULT 0,
    transcript TEXT DEFAULT '',
    analysis TEXT DEFAULT '',
    created_at BIGINT NOT NULL,
    UNIQUE (session_id, idx)
  );
  CREATE INDEX IF NOT EXISTS idx_ca_session ON cefr_answers(session_id);
  CREATE INDEX IF NOT EXISTS idx_cs_started ON cefr_sessions(started_at);
`;

// 0–75 ball → milliy sertifikat darajasi
const levelOf = (score) => (score >= 65 ? 'C1' : score >= 51 ? 'B2' : score >= 38 ? 'B1' : 'B1 dan past');
const score75 = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(75, n)) : null;
};

const PART_DESC = {
  '1.1': 'Part 1.1 — a short personal question (30 seconds)',
  '1.2': 'Part 1.2 — a short question about two photos (30 seconds)',
  '2': 'Part 2 — describing a picture and answering three related questions in one long turn (2 minutes)',
  '3': 'Part 3 — a balanced argument on a topic using two "for" and two "against" points (2 minutes)',
};

const ANSWER_PROMPT = (step) => `You are an experienced examiner of the Uzbekistan national foreign language certificate
(Multilevel CEFR exam), Speaking section. The candidate is answering ${PART_DESC[step.part]}.

Task shown to the candidate:
${step.task}

Listen to the recording carefully. Judge pronunciation from the audio itself.
Assess against the CEFR descriptors: fluency and coherence, vocabulary range, grammatical range and accuracy,
pronunciation, and task achievement (did the candidate answer every part of the task${step.part === '3' ? ', using two points from each list and giving a balanced argument' : ''}?).
If the recording is empty, silent or unintelligible, set every level to "A1", task_score to 0, and say so in the notes.

Return JSON only, no markdown:
{
  "transcript": "exact words the candidate said, with natural punctuation",
  "word_count": number,
  "level": "A1 | A2 | B1 | B2 | C1",
  "task_score": number from 0 to 75 for this answer on the national 75-point scale,
  "notes": { "fluency": "one sentence", "vocabulary": "one sentence", "grammar": "one sentence", "pronunciation": "one sentence", "task": "one sentence" },
  "errors": [ { "said": "what the candidate said", "better": "corrected version", "type": "grammar | vocabulary | pronunciation" } ]
}
Max 4 errors, the most important ones. All text in English.`;

const FINAL_PROMPT = (data) => `You are an experienced examiner of the Uzbekistan national foreign language certificate
(Multilevel CEFR exam), Speaking section. Below are your own notes on every answer of one candidate, with transcripts.
The test has Part 1.1 (personal questions), Part 1.2 (photo questions), Part 2 (picture description, long turn)
and Part 3 (balanced for/against argument).

${JSON.stringify(data, null, 1)}

Give the final Speaking score on the national 75-point scale. Level bands: C1 = 65–75, B2 = 51–64, B1 = 38–50, below B1 = 0–37.
Weigh Part 2 and Part 3 more heavily than Part 1. Missing or empty answers lower the score.
Return JSON only, no markdown:
{
  "score": number from 0 to 75,
  "criteria": {
    "fluency": { "score": number 0-75, "comment": "2 sentences" },
    "vocabulary": { "score": number 0-75, "comment": "2 sentences" },
    "grammar": { "score": number 0-75, "comment": "2 sentences" },
    "pronunciation": { "score": number 0-75, "comment": "2 sentences" },
    "task": { "score": number 0-75, "comment": "2 sentences" }
  },
  "parts": { "1.1": "one sentence", "1.2": "one sentence", "2": "one sentence", "3": "one sentence" },
  "strengths": ["3 short bullet points"],
  "improvements": [ { "issue": "short title", "example": "what the candidate said", "better": "how to say it", "advice": "one sentence of practical advice" } ],
  "next_steps": ["3 concrete things to practise before the next test"],
  "summary": "3-4 sentences addressed to the candidate, encouraging but honest"
}
Max 4 improvements. All text in English.`;

module.exports = function mountCefr(app, ctx) {
  const { q, one, tx, h, clean, intId, shuffle, requireAdmin } = ctx;

  const counts = () => one(`SELECT
    (SELECT COUNT(*) FROM cefr_items WHERE active AND part='1.1') p11,
    (SELECT COUNT(*) FROM cefr_items WHERE active AND part='1.2') p12,
    (SELECT COUNT(*) FROM cefr_items WHERE active AND part='2') p2,
    (SELECT COUNT(*) FROM cefr_items WHERE active AND part='3') p3`);
  const ready = (c) => c.p11 >= COUNTS.p11 && c.p12 >= 1 && c.p2 >= 1 && c.p3 >= 1;

  // ---------- O'QUVCHI ----------
  app.get('/api/cefr/status', h(async (req, res) => {
    const c = await counts();
    res.json({ enabled: !!KEY() && ready(c), timings: TIMINGS });
  }));

  app.post('/api/cefr/sessions', h(async (req, res) => {
    if (!KEY()) return res.status(503).json({ error: 'AI baholash hozircha sozlanmagan' });
    const b = req.body;
    const name = clean(b.student_name, 100), phone = clean(b.phone, 30);
    if (name.length < 3) return res.status(400).json({ error: 'Ism-familiyani to\'liq kiriting' });
    if (phone.replace(/\D/g, '').length < 9) return res.status(400).json({ error: 'Telefon raqamni to\'g\'ri kiriting' });

    // Kirish: Registon o'quvchisi ustoz/guruhni tanlaydi, tashqaridan kelgan kod kiritadi (IELTS bilan umumiy kodlar)
    const guest = String(b.student_type || '').toLowerCase() === 'guest';
    let teacherId = null, groupId = null, teacherName = '', groupName = '', code = '';
    if (guest) {
      code = normCode(b.code);
      if (!code) return res.status(400).json({ error: 'Kirish kodini kiriting' });
      const row = await one('SELECT * FROM speak_codes WHERE code=$1', [code]);
      if (!row) return res.status(400).json({ error: 'Bunday kod topilmadi' });
      if (!row.active) return res.status(400).json({ error: 'Bu kod bekor qilingan' });
      if (row.expires_at && Number(row.expires_at) < Date.now()) return res.status(400).json({ error: 'Bu kodning muddati tugagan' });
      if (row.used >= row.max_uses) return res.status(400).json({ error: 'Bu kod allaqachon ishlatilgan' });
    } else {
      const c = await one(`SELECT (SELECT COUNT(*) FROM teachers WHERE active) t, (SELECT COUNT(*) FROM study_groups WHERE active) g`);
      if (c.t > 0) {
        const t = await one('SELECT id, name FROM teachers WHERE id=$1 AND active', [intId(b.teacher_id)]);
        if (!t) return res.status(400).json({ error: 'Ustozingizni ro\'yxatdan tanlang' });
        teacherId = t.id; teacherName = t.name;
      }
      if (c.g > 0) {
        const g = await one('SELECT id, name, teacher_id FROM study_groups WHERE id=$1 AND active', [intId(b.group_id)]);
        if (!g) return res.status(400).json({ error: 'Guruhingizni ro\'yxatdan tanlang' });
        if (teacherId && g.teacher_id && g.teacher_id !== teacherId) return res.status(400).json({ error: 'Bu guruh tanlangan ustozga tegishli emas' });
        groupId = g.id; groupName = g.name;
      }
    }

    const items = await q('SELECT * FROM cefr_items WHERE active ORDER BY id');
    const of = (p) => items.filter((x) => x.part === p);
    // rasmi yuklangan to'plamlar birinchi navbatda tanlanadi
    const pickOne = (list) => {
      const withImg = list.filter((x) => lines(x.images).length);
      return shuffle(withImg.length ? withImg : list)[0];
    };
    const p11 = shuffle(of('1.1')).slice(0, COUNTS.p11);
    const p12 = pickOne(of('1.2')), p2 = pickOne(of('2')), p3 = shuffle(of('3'))[0];
    if (p11.length < COUNTS.p11 || !p12 || !p2 || !p3) return res.status(400).json({ error: 'Savollar banki hali to\'ldirilmagan' });

    // Imtihon rejasi: kirish matnlari (yozilmaydi) va javob yoziladigan savollar
    const plan = [];
    let n = 0;
    const qn = () => ++n;
    plan.push({ kind: 'intro', part: '1.1', section: 1, text: TEXTS.part1 });
    for (const x of p11) {
      const num = qn();
      plan.push({ kind: 'q', part: '1.1', section: 1, num, item_id: x.id, text: x.title, say: `Question ${num}. ${x.title}`, ...TIMINGS['1.1'] });
    }
    const imgs12 = lines(p12.images).slice(0, 2);
    for (const text of lines(p12.questions).slice(0, COUNTS.p12)) {
      const num = qn();
      plan.push({ kind: 'q', part: '1.2', section: 1, num, item_id: p12.id, text, say: `Question ${num}. ${text}`,
        images: imgs12, caption: p12.caption, ...TIMINGS['1.2'] });
    }
    plan.push({ kind: 'intro', part: '2', section: 2, text: TEXTS.part2 });
    {
      const num = qn(), qs = lines(p2.questions).slice(0, 3);
      plan.push({ kind: 'q', part: '2', section: 2, num, item_id: p2.id, text: 'Look at the photograph.', bullets: qs,
        say: `Question ${num}. Look at the photograph. ${qs.join(' ')}`,
        images: lines(p2.images).slice(0, 1), caption: p2.caption, ...TIMINGS['2'] });
    }
    plan.push({ kind: 'intro', part: '3', section: 3, text: TEXTS.part3 });
    {
      const num = qn();
      plan.push({ kind: 'q', part: '3', section: 3, num, item_id: p3.id, text: p3.title,
        pros: lines(p3.pros), cons: lines(p3.cons), say: `Question ${num}. ${p3.title}`, ...TIMINGS['3'] });
    }
    plan.forEach((s, i) => { s.idx = i; });

    const id = crypto.randomUUID(), now = Date.now();
    const ok = await tx(async (c) => {
      if (guest) {
        const r = await c.query(
          `UPDATE speak_codes SET used = used + 1
             WHERE code=$1 AND active AND used < max_uses AND (expires_at IS NULL OR expires_at > $2) RETURNING id`, [code, now]);
        if (!r.rowCount) return false;
      }
      await c.query(
        `INSERT INTO cefr_sessions (id, student_name, phone, teacher, group_name, teacher_id, group_id, student_type, code, plan, started_at, model)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [id, name, phone, teacherName, groupName, teacherId, groupId, guest ? 'guest' : 'registon', code, JSON.stringify(plan), now, MODEL]);
      return true;
    });
    if (!ok) return res.status(400).json({ error: 'Bu kod allaqachon ishlatilgan' });
    res.json({ session_id: id, plan, closing: TEXTS.closing });
  }));

  // Bitta javob: audio saqlanadi va darhol baholanadi
  app.post('/api/cefr/sessions/:id/answers', h(async (req, res) => {
    const s = await one('SELECT * FROM cefr_sessions WHERE id=$1', [req.params.id]);
    if (!s) return res.status(404).json({ error: 'Sessiya topilmadi' });
    if (s.finished_at) return res.status(409).json({ error: 'Imtihon yakunlangan' });
    const plan = JSON.parse(s.plan);
    const idx = intId(req.body.idx);
    const step = plan.find((p) => p.idx === idx && p.kind === 'q');
    if (!step) return res.status(400).json({ error: 'Savol topilmadi' });

    const mime = String(req.body.mime || 'audio/webm').split(';')[0];
    if (!AUDIO_MIMES.includes(mime)) return res.status(400).json({ error: 'Audio formati qo\'llab-quvvatlanmaydi' });
    const b64 = String(req.body.audio || '');
    if (b64.length < 500) return res.status(400).json({ error: 'Audio yozilmadi — mikrofonni tekshiring' });
    if (b64.length > 8_000_000) return res.status(413).json({ error: 'Audio juda katta' });
    const duration = Math.max(0, Math.min(600, parseInt(req.body.duration_sec) || 0));

    let url = '';
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      try {
        const { put } = require('@vercel/blob');
        const ext = mime.includes('mp4') || mime.includes('m4a') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('wav') ? 'wav' : 'webm';
        const blob = await put(`cefr/${s.id}/${idx}.${ext}`, Buffer.from(b64, 'base64'), { access: 'public', contentType: mime, addRandomSuffix: true });
        url = blob.url;
      } catch (e) { console.error('blob:', e.message); }
    }

    const task = taskOf(step);
    const a = await gradeAnswer(step, mime, b64);

    await q(`INSERT INTO cefr_answers (session_id, idx, part, question, audio_url, duration_sec, transcript, analysis, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT (session_id, idx) DO UPDATE SET audio_url=EXCLUDED.audio_url, duration_sec=EXCLUDED.duration_sec,
               transcript=EXCLUDED.transcript, analysis=EXCLUDED.analysis, created_at=EXCLUDED.created_at`,
      [s.id, idx, step.part, task.slice(0, 2000), url, duration, clean(a.transcript, 6000), JSON.stringify(a), Date.now()]);
    res.json({ ok: true, idx, graded: !a.failed });
  }));

  // Bitta javobni AI'ga baholatish (o'quvchi topshirganda va admin qayta baholaganda)
  const taskOf = (step) => (step.part === '3'
    ? `Topic: ${step.text}\nFOR: ${(step.pros || []).join(' | ')}\nAGAINST: ${(step.cons || []).join(' | ')}`
    : step.part === '2'
      ? `${step.text} (${step.caption || 'a photograph'})\n${(step.bullets || []).map((b) => '- ' + b).join('\n')}`
      : step.part === '1.2' ? `${step.text} (Photos: ${step.caption || 'two photos'})` : step.text);
  async function gradeAnswer(step, mime, b64) {
    let a;
    try {
      a = await gemini([{ text: ANSWER_PROMPT({ ...step, task: taskOf(step) }) }, { inlineData: { mimeType: mime, data: b64 } }]);
    } catch (e) {
      console.error('gemini cefr answer:', e.message);
      a = { transcript: '', word_count: 0, notes: { error: e.message }, errors: [], failed: true };
    }
    a.task_score = score75(a.task_score);
    return a;
  }

  // Umumiy baho. Xatoda istisno otadi.
  async function gradeSession(s) {
    const plan = JSON.parse(s.plan).filter((p) => p.kind === 'q');
    const answers = await q('SELECT * FROM cefr_answers WHERE session_id=$1 ORDER BY idx', [s.id]);
    const got = answers.filter((x) => x.transcript && x.transcript.trim().length > 1);
    if (!got.length) throw new Error('Baholash uchun javob topilmadi');
    // javob berilmagan savollar ham hisobotga "bo'sh" bo'lib kiradi — ball pasayadi
    const data = plan.map((p) => {
      const x = answers.find((a) => a.idx === p.idx);
      if (!x || !x.transcript) return { part: p.part, question: p.text, answered: false };
      const an = JSON.parse(x.analysis || '{}');
      return { part: p.part, question: x.question, transcript: x.transcript, seconds: x.duration_sec, level: an.level, task_score: an.task_score, notes: an.notes, errors: an.errors };
    });
    const r = await gemini([{ text: FINAL_PROMPT(data) }], { temperature: 0.1 });
    const crit = r.criteria || {};
    for (const k of Object.keys(crit)) if (crit[k]) crit[k].score = score75(crit[k].score);
    const vals = Object.values(crit).map((c) => c && c.score).filter((v) => v !== null && v !== undefined);
    r.score = score75(r.score) ?? (vals.length ? score75(vals.reduce((a, b) => a + b, 0) / vals.length) : 0);
    r.level = levelOf(r.score);              // daraja AI emas, milliy shkala bo'yicha hisoblanadi
    r.student_name = s.student_name;
    r.answered = got.length;
    r.total = plan.length;
    await q('UPDATE cefr_sessions SET result=$1, score=$2, level=$3 WHERE id=$4', [JSON.stringify(r), r.score, r.level, s.id]);
    return r;
  }

  // O'quvchi imtihonni yakunlaydi. Natija o'quvchiga QAYTARILMAYDI — uni faqat admin (examiner) ko'radi.
  app.post('/api/cefr/sessions/:id/finish', h(async (req, res) => {
    const s = await one('SELECT * FROM cefr_sessions WHERE id=$1', [req.params.id]);
    if (!s) return res.status(404).json({ error: 'Sessiya topilmadi' });
    if (!s.finished_at) await q('UPDATE cefr_sessions SET finished_at=$1 WHERE id=$2', [Date.now(), s.id]);
    if (!s.result) {
      try { await gradeSession(s); } catch (e) { console.error('cefr grade:', e.message); }  // admin keyin qayta baholay oladi
    }
    res.json({ ok: true });
  }));

  // ---------- ADMIN ----------
  const admin = require('express').Router();
  admin.use(requireAdmin);

  admin.get('/config', h(async (req, res) => {
    const c = await counts();
    const st = await one(`SELECT (SELECT COUNT(*) FROM cefr_sessions WHERE finished_at IS NOT NULL) done,
      (SELECT COALESCE(ROUND(AVG(score)),0) FROM cefr_sessions WHERE score IS NOT NULL) avg_score,
      (SELECT COUNT(*) FROM cefr_items) items,
      (SELECT COUNT(*) FROM cefr_items WHERE part IN ('1.2','2') AND images='') no_image`);
    res.json({ ...c, ...st, ready: ready(c), key: !!KEY(), model: MODEL, blob: !!process.env.BLOB_READ_WRITE_TOKEN, timings: TIMINGS });
  }));

  admin.get('/items', h(async (req, res) => {
    res.json(await q('SELECT * FROM cefr_items ORDER BY part, active DESC, id'));
  }));
  const fields = (b) => {
    const part = PARTS.includes(String(b.part)) ? String(b.part) : null;
    if (!part) return { error: 'Qismni tanlang' };
    const title = clean(b.title, 500);
    if (!title) return { error: part === '1.1' ? 'Savol matnini kiriting' : 'Mavzuni kiriting' };
    const ml = (v, n) => lines(v).map((l) => clean(l, 400)).slice(0, n).join('\n');
    const questions = part === '1.2' || part === '2' ? ml(b.questions, part === '2' ? 3 : COUNTS.p12) : '';
    if (part === '1.2' && lines(questions).length < COUNTS.p12) return { error: `Rasmli to'plamga ${COUNTS.p12} ta savol yozing` };
    if (part === '2' && lines(questions).length < 3) return { error: '2-qism uchun 3 ta savol yozing' };
    const images = part === '1.2' || part === '2'
      ? lines(b.images).filter((u) => /^https?:\/\//.test(u) || u.startsWith('/')).slice(0, part === '2' ? 1 : 2).join('\n') : '';
    const pros = part === '3' ? ml(b.pros, 6) : '', cons = part === '3' ? ml(b.cons, 6) : '';
    if (part === '3' && (lines(pros).length < 2 || lines(cons).length < 2)) return { error: 'Har ikki ro\'yxatga kamida 2 tadan band yozing' };
    return { v: [part, title, questions, images, clean(b.caption, 400), pros, cons, b.active !== false] };
  };
  admin.post('/items', h(async (req, res) => {
    const f = fields(req.body);
    if (f.error) return res.status(400).json(f);
    const r = await one(`INSERT INTO cefr_items (part, title, questions, images, caption, pros, cons, active, created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [...f.v, Date.now()]);
    res.json({ id: r.id });
  }));
  admin.put('/items/:id', h(async (req, res) => {
    const f = fields(req.body);
    if (f.error) return res.status(400).json(f);
    await q(`UPDATE cefr_items SET part=$1, title=$2, questions=$3, images=$4, caption=$5, pros=$6, cons=$7, active=$8 WHERE id=$9`,
      [...f.v, intId(req.params.id)]);
    res.json({ ok: true });
  }));
  admin.delete('/items/:id', h(async (req, res) => {
    await q('DELETE FROM cefr_items WHERE id=$1', [intId(req.params.id)]);
    res.json({ ok: true });
  }));
  // Rasm yuklash: brauzer rasmni kichraytirib (JPEG) yuboradi, server Vercel Blob'ga saqlaydi
  admin.post('/image', h(async (req, res) => {
    if (!process.env.BLOB_READ_WRITE_TOKEN) return res.status(400).json({ error: 'Fayl ombori (Vercel Blob) ulanmagan' });
    const mime = String(req.body.mime || '').toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) return res.status(400).json({ error: 'Faqat JPG, PNG yoki WEBP rasm' });
    const b64 = String(req.body.data || '').replace(/^data:[^,]+,/, '');
    if (b64.length < 100) return res.status(400).json({ error: 'Rasm bo\'sh' });
    if (b64.length > 4_000_000) return res.status(413).json({ error: 'Rasm juda katta (3 MB gacha)' });
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const name = String(req.body.name || 'rasm').replace(/\.[a-z0-9]+$/i, '').replace(/[^\w\-]+/g, '_').slice(0, 60) || 'rasm';
    const { put } = require('@vercel/blob');
    const blob = await put(`cefr-img/${name}.${ext}`, Buffer.from(b64, 'base64'), { access: 'public', contentType: mime, addRandomSuffix: true });
    res.json({ url: blob.url });
  }));

  // Ko'p savolni birvarakayiga qo'shish.
  //  1.1 — har qatorda bitta savol.
  //  1.2 / 2 — bloklar bo'sh qator bilan ajratiladi: 1-qator mavzu, keyingilari savollar.
  //  3 — bloklar bo'sh qator bilan: 1-qator mavzu, "+" bilan boshlangan — for, "-" bilan — against.
  admin.post('/items/bulk', h(async (req, res) => {
    const part = PARTS.includes(String(req.body.part)) ? String(req.body.part) : null;
    if (!part) return res.status(400).json({ error: 'Qismni tanlang' });
    const raw = String(req.body.text || '').replace(/\r/g, '');
    const strip = (l) => l.replace(/^\s*(\d+[.)]|[•*])\s*/, '').trim();
    const rows = [], errors = [];
    if (part === '1.1') {
      for (const l of raw.split('\n').map(strip).filter((l) => l.length > 3)) rows.push({ part, title: l });
    } else {
      const blocks = raw.split(/\n\s*\n/).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
      blocks.forEach((b, i) => {
        const title = strip(b[0]);
        if (part === '3') {
          const pros = b.slice(1).filter((l) => l.startsWith('+')).map((l) => l.slice(1).trim()).filter(Boolean);
          const cons = b.slice(1).filter((l) => /^[-–—]/.test(l)).map((l) => l.replace(/^[-–—]\s*/, '').trim()).filter(Boolean);
          rows.push({ part, title, pros: pros.join('\n'), cons: cons.join('\n'), n: i + 1 });
        } else {
          rows.push({ part, title, questions: b.slice(1).map(strip).join('\n'), n: i + 1 });
        }
      });
    }
    if (!rows.length) return res.status(400).json({ error: 'Savollar topilmadi — namunadagi tartibda yozing' });
    if (rows.length > 200) return res.status(400).json({ error: 'Bir vaqtda 200 tagacha qo\'shish mumkin' });
    const ok = [];
    for (const r of rows) {
      const f = fields(r);
      if (f.error) errors.push(`${r.n ? r.n + '-blok' : r.title.slice(0, 40)}: ${f.error}`); else ok.push(f.v);
    }
    if (errors.length) return res.status(400).json({ error: errors.slice(0, 5).join('\n') + (errors.length > 5 ? `\n… yana ${errors.length - 5} ta xato` : '') });
    await tx(async (c) => {
      for (const v of ok) {
        await c.query(`INSERT INTO cefr_items (part, title, questions, images, caption, pros, cons, active, created_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [...v, Date.now()]);
      }
    });
    res.json({ added: ok.length });
  }));

  admin.post('/seed', h(async (req, res) => {
    const c = await one('SELECT COUNT(*) n FROM cefr_items');
    if (c.n > 0 && !req.body.force) return res.status(400).json({ error: 'Savollar banki bo\'sh emas' });
    const SEED = require('./cefr-seed');
    await tx(async (cl) => {
      for (const x of SEED) {
        await cl.query(`INSERT INTO cefr_items (part, title, questions, images, caption, pros, cons, created_at)
          VALUES ($1,$2,$3,'',$4,$5,$6,$7)`,
          [x.part, x.title, (x.questions || []).join('\n'), x.caption || '', (x.pros || []).join('\n'), (x.cons || []).join('\n'), Date.now()]);
      }
    });
    res.json({ added: SEED.length });
  }));

  admin.get('/sessions', h(async (req, res) => {
    const where = ['1=1'], params = [];
    const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
    if (req.query.teacher_id) add('s.teacher_id = ?', intId(req.query.teacher_id));
    if (req.query.search) { params.push(`%${req.query.search}%`); where.push(`(s.student_name ILIKE $${params.length} OR s.phone ILIKE $${params.length})`); }
    if (req.query.status === 'done') where.push('s.finished_at IS NOT NULL');
    if (req.query.status === 'open') where.push('s.finished_at IS NULL');
    if (req.query.type === 'guest') where.push("s.student_type = 'guest'");
    if (req.query.type === 'registon') where.push("s.student_type <> 'guest'");
    res.json(await q(`SELECT s.id, s.student_name, s.phone, s.teacher, s.group_name, s.started_at, s.finished_at,
        s.score, s.level, s.teacher_score, s.student_type, s.code,
        (SELECT COUNT(*) FROM cefr_answers a WHERE a.session_id=s.id) answers
      FROM cefr_sessions s WHERE ${where.join(' AND ')} ORDER BY s.started_at DESC LIMIT 500`, params));
  }));
  admin.get('/sessions/:id', h(async (req, res) => {
    const s = await one('SELECT * FROM cefr_sessions WHERE id=$1', [req.params.id]);
    if (!s) return res.status(404).json({ error: 'Topilmadi' });
    const answers = await q('SELECT * FROM cefr_answers WHERE session_id=$1 ORDER BY idx', [s.id]);
    res.json({ ...s, plan: JSON.parse(s.plan), result: s.result ? JSON.parse(s.result) : null,
      answers: answers.map((a) => ({ ...a, analysis: a.analysis ? JSON.parse(a.analysis) : null })) });
  }));
  // Qayta baholash: AI xatosi bilan qolgan javoblarni saqlangan audio orqali qayta tekshiradi, keyin umumiy baho
  admin.post('/sessions/:id/grade', h(async (req, res) => {
    const s = await one('SELECT * FROM cefr_sessions WHERE id=$1', [req.params.id]);
    if (!s) return res.status(404).json({ error: 'Topilmadi' });
    const plan = JSON.parse(s.plan);
    const answers = await q('SELECT * FROM cefr_answers WHERE session_id=$1 ORDER BY idx', [s.id]);
    let redone = 0, noAudio = 0;
    for (const x of answers) {
      const an = JSON.parse(x.analysis || '{}');
      if (!an.failed && x.transcript) continue;
      if (!x.audio_url) { noAudio++; continue; }
      const step = plan.find((p) => p.idx === x.idx);
      if (!step) continue;
      const r = await fetch(x.audio_url);
      if (!r.ok) { noAudio++; continue; }
      const buf = Buffer.from(await r.arrayBuffer());
      const mime = (r.headers.get('content-type') || 'audio/webm').split(';')[0];
      const a = await gradeAnswer(step, AUDIO_MIMES.includes(mime) ? mime : 'audio/webm', buf.toString('base64'));
      if (a.failed) return res.status(502).json({ error: 'AI xatosi: ' + (a.notes && a.notes.error) });
      await q('UPDATE cefr_answers SET transcript=$1, analysis=$2 WHERE id=$3', [clean(a.transcript, 6000), JSON.stringify(a), x.id]);
      redone++;
    }
    try {
      const r = await gradeSession(s);
      if (!s.finished_at) await q('UPDATE cefr_sessions SET finished_at=$1 WHERE id=$2', [Date.now(), s.id]);
      res.json({ ok: true, score: r.score, level: r.level, redone, noAudio });
    } catch (e) {
      res.status(502).json({ error: 'Baholab bo\'lmadi: ' + e.message });
    }
  }));
  admin.put('/sessions/:id/teacher', h(async (req, res) => {
    await q('UPDATE cefr_sessions SET teacher_score=$1, teacher_note=$2 WHERE id=$3',
      [score75(req.body.teacher_score), clean(req.body.teacher_note, 2000), req.params.id]);
    res.json({ ok: true });
  }));
  admin.delete('/sessions/:id', h(async (req, res) => {
    await q('DELETE FROM cefr_sessions WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  }));

  app.use('/api/admin/cefr', admin);
};

module.exports.SCHEMA = SCHEMA;
module.exports.levelOf = levelOf;
