'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/generate.js');
const draft = require('../js/draft.js');

function input(extra = {}) {
  return handler.normalizePayload({ studentName: 'Мира', gender: 'female', ...extra });
}

function isolate(t) {
  // No live model calls or production credentials in these tests.
  const env = process.env;
  process.env = {};
  t.after(() => { process.env = env; });
  t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected request'); });
}

async function generate(body) {
  const result = {};
  await handler({ method: 'POST', body }, {
    setHeader() {},
    status(code) { result.status = code; return this; },
    json(value) { result.data = value; }
  });
  assert.equal(result.status, 200);
  return result.data;
}

function answer(content, finish_reason = 'stop') {
  return { ok: true, json: async () => ({ choices: [{ finish_reason, message: { content } }] }) };
}

test('small lesson: one source of facts and no minimum character count', () => {
  const data = input({ detail: 'Сама нарисовала фон для игры.', recentPatterns: ['Чужой отчёт'] });
  const system = handler.buildSystemPrompt(data);
  const fields = handler.buildUserPrompt(data);
  assert.ok(system.length + fields.length < 1900);
  assert.doesNotMatch(system + fields, /500-800|Чужой отчёт|Пример:/);
  assert.equal(JSON.parse(fields).наблюдение, data.detail);
  assert.match(draft.compose(data), /Мира сама нарисовала фон для игры/);
});

test('group, module and student keep separate facts', () => {
  const group = input({mode:'group',groupOccasion:'module_start',module:'Scratch',positiveTags:['Помогал ребятам'],kiberons:'32'});
  assert.doesNotMatch(handler.buildUserPrompt(group) + draft.compose(group), /Мира|Помогал|32/);
  assert.match(draft.compose(group), /уважаемые родители![\s\S]*Scratch/);
  const module = input({mode:'module',projectName:'Лабиринт',module:'Godot',greeting:'none'});
  assert.match(draft.compose(module), /^Завершили.*Godot[\s\S]*Лабиринт/);
  const student = input({mode:'student', positiveTags:['Стал увереннее'], nuanceTags:['Любит работать в своём темпе']});
  assert.match(draft.compose(student), /Мира стала увереннее/);
  assert.doesNotMatch(draft.compose(student), /Сегодня|уроке/);
});

test('local fallback with no keys keeps reward, URL and gender without adding plans', async t => {
  isolate(t);
  const r = await generate(input({ positiveTags:['Сам нашёл и исправил ошибку'],projectLink:'https://example.org/a__b',kiberons:22 }));
  assert.equal(r.fallbackReason,'no_keys');
  assert.match(r.text,/Мира сама нашла и исправила ошибку/);
  assert.match(r.text,/22 киберона/);
  assert.match(r.text,/example.org\/a__b/);
  assert.doesNotMatch(r.text,/будем|продолжим/i);
  assert.equal(fetch.mock.callCount(),0);
});

test('only one Cloud.ru attempt even after 6.5s, unrelated history never sent', async t => {
  isolate(t);
  process.env.CLOUDRU_API_KEY = 'test';
  t.mock.timers.enable({ apis:['setTimeout','Date'] });
  let finish;
  fetch.mock.mockImplementation((url, opts) => new Promise(resolve => {
    assert.doesNotMatch(opts.body,/Private history/);
    finish = () => resolve(answer('Мира нарисовала фон.'));
  }));
  const r = generate(input({detail:'Нарисовала фон',recentPatterns:['Private history'],kiberons:11}));
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(7200);
  assert.equal(fetch.mock.callCount(),1);
  finish();
  const data = await r;
  assert.equal(data.isFallback,false);
  assert.match(data.text,/11 киберонов/);
});

test('timeout across providers is bounded, no second copy of the same request', async t => {
  isolate(t);
  process.env.CLOUDRU_API_KEY = process.env.MISTRAL_API_KEY = 'test';
  t.mock.timers.enable({ apis:['setTimeout','Date'] });
  fetch.mock.mockImplementation((url,opts) => new Promise((resolve,reject) => {
    opts.signal.addEventListener('abort', () => reject(opts.signal.reason));
  }));
  const task = generate(input({detail:'Нарисовала фон.'}));
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(9400);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(4100);
  const r = await task;
  assert.equal(r.isFallback,true);
  assert.equal(r.latencyMs,13500);
  assert.equal(fetch.mock.callCount(),2);
});

test('truncated answers go to the next provider', async t => {
  isolate(t);
  process.env.CLOUDRU_API_KEY = process.env.MISTRAL_API_KEY = 'test';
  fetch.mock.mockImplementationOnce(async () => answer('Мира начала рисовать и','length'));
  fetch.mock.mockImplementation(async () => answer('Мира рисовала фон.'));
  const r = await generate(input({detail:'Рисовала фон.'}));
  assert.equal(r.text,'Мира рисовала фон.');
  assert.equal(fetch.mock.callCount(),2);
});

test('reject unsupported claims while allowing explicit facts', async t => {
  isolate(t);
  process.env.CLOUDRU_API_KEY = 'test';
  fetch.mock.mockImplementation(async () => answer('Мира выступила без подсказок.'));
  const r = await generate(input({detail:'Показала свою работу.'}));
  assert.equal(r.fallbackReason,'quality');
  assert.doesNotMatch(r.text,/подсказок/);
  const valid = await generate(input({detail:'Выступила без подсказок.'}));
  assert.equal(valid.isFallback,false);
  assert.equal(draft.suspect('Встречаемся в 13:15.',input({mode:'group',detail:'Начало в 16:00.'})),true);
});

test('selected fragment and typo correction do not inherit length targets', () => {
  const fragment = input({action:'edit_selection',selectionText:'рисую',selectionBefore:'А'.repeat(700),selectionAfter:' фон'});
  const info = JSON.parse(handler.buildUserPrompt(fragment));
  assert.equal(info.до.length,280);
  assert.equal(info.выделение,'рисую');
  assert.doesNotMatch(handler.buildSystemPrompt(fragment),/абзаца|Стандарт/);
  const typo = input({action:'edit',editAction:'fix_errors', draftText:'Наш проэкт'});
  assert.equal(JSON.parse(handler.buildUserPrompt(typo)).исходник,'Наш проэкт');
  assert.doesNotMatch(handler.buildSystemPrompt(typo),/похвал|абзаца/);
});

test('style analysis stays separate, custom greeting and disabled emoji are respected', async t => {
  isolate(t);
  const style = await generate({action:'analyze_style',styleSamples:'Добрый день! Спасибо, что пришли.'});
  assert.ok(style.profile.summary);
  const report = await generate(input({greeting:'custom',customGreeting:'Добрый вечер!',detail:'Самостоятельно проверила игру 😊',emojiMode:'none'}));
  assert.match(report.text,/^Добрый вечер!/);
  assert.doesNotMatch(report.text,/😊/);
});

test('legacy compact length does not override the requested length on the updated server', () => {
  const request = input({length:'short',requestedLength:'standard',topic:'Анимация'});
  assert.equal(request.length,'standard');
  assert.match(handler.buildSystemPrompt(request),/Фактов мало/);
});
