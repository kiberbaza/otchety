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
  t.mock.timers.tick(32900);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(4100);
  const r = await task;
  assert.equal(r.isFallback,true);
  assert.equal(r.latencyMs,37000);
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

test('student notes stay personal and preserve the original episode', () => {
  const data = input({mode:'student', length:'detailed', tone:'warm',
    detail:'Легко делает презентации.\nПонравился Python.\nОсенью показала мне диплом.'});
  const prompt = handler.buildSystemPrompt(data);
  assert.doesNotMatch(prompt, /объясни техническую часть/);
  const local = draft.compose(data);
  assert.match(local,/Ей понравился Python\.\n\nПомню, осенью показала мне диплом\./);
  assert.equal(draft.suspect(local, data),false);
  for (const extra of ['Python - это язык программирования.', 'С гордостью достала диплом.',
    'Это говорит о том, что она готова к сложным проектам.']) {
    assert.equal(draft.suspect(local + ' ' + extra, data),true);
  }
  assert.equal(draft.suspect('Ей понравился Python.', data), true);
  assert.equal(draft.formatStudent('Добрый день! Мира показала диплом', data),'Здравствуйте!\n\nМира показала диплом.');
  assert.equal(draft.formatStudent('Здравствуйте! Мира рисует', {...data,greeting:'none'}),'Мира рисует.');
  assert.equal(draft.formatStudent('рисует', {...data, action:'edit_selection'}),'рисует');
});

test('regeneration uses the notes, with explicit manual or history text preserved', () => {
  const body = {mode:'student',action:'edit',reportAction:'regenerate',
    previousText:'История из другой версии.',detail:'Мира рисует.',draftText:'Старый текст.'};
  const data = input(body);
  assert.equal(data.action,'regenerate');
  assert.doesNotMatch(handler.buildUserPrompt(data), /История|Старый текст/);
  assert.match(handler.buildUserPrompt(input({...body,manualSource:true})),/История/);
  assert.match(handler.buildUserPrompt(input({...body,detail:''})),/История/);
});

test('GigaChat 4 retries a fast HTTP 503 once and formats the result as a student report', async t => {
  isolate(t);
  process.env.CLOUDRU_API_KEY = 'test';
  t.mock.timers.enable({ apis:['setTimeout','Date'] });
  fetch.mock.mockImplementationOnce(async () => ({ok:false,status:503}));
  fetch.mock.mockImplementation(async () => answer('Мире понравился Python'));
  const task = generate({studentName:'Мира',gender:'female',mode:'student',length:'detailed',tone:'warm',
    action:'edit',reportAction:'generate',editAction:'more_natural',detail:'Понравился Python.',draftText:'Ей понравился Python.'});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fetch.mock.callCount(),1);
  t.mock.timers.tick(1500);
  const r = await task;
  assert.equal(fetch.mock.callCount(),2);
  assert.equal(r.text,'Здравствуйте!\n\nМире понравился Python.');
  assert.equal(r.isFallback,false);
  const req = JSON.parse(fetch.mock.calls[1].arguments[1].body);
  assert.match(req.model,/GigaChat-4/);
  assert.equal(req.chat_template_kwargs.reasoning,false);
  assert.equal(req.temperature,0.35);
  assert.match(req.messages[0].content,/Не давай определений/);
  assert.ok(req.max_tokens >= 1100);
});

test('no retries for access errors or long cooldowns, no provider body in response',async t => {
  isolate(t);
  process.env.CLOUDRU_API_KEY = 'test';
  for (const [status,reason] of [[401,'access_denied'],[429,'rate_limited'],[400,'configuration']]) {
    fetch.mock.mockImplementationOnce(async () => ({ok:false,status,headers:{get:()=> '30'},text:async()=> 'PRIVATE'}));
    const r = await generate(input({detail:'Рисует.'}));
    assert.equal(r.retryHandled,true);
    assert.equal(r.fallbackReason,reason);
    assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
  }
  assert.equal(fetch.mock.callCount(),3);
});

test('a second fast failure terminates the chain, no repeated client retry',async t => {
  isolate(t);
  process.env.CLOUDRU_API_KEY = 'test';
  t.mock.timers.enable({apis:['setTimeout','Date']});
  fetch.mock.mockImplementation(async () => ({ok:false,status:429,headers:{get:()=> '2'}}));
  const task = generate(input({detail:'Рисует.'}));
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(1999);
  assert.equal(fetch.mock.callCount(),1);
  t.mock.timers.tick(1);
  const r = await task;
  assert.equal(r.fallbackReason,'rate_limited');
  assert.equal(r.retryHandled,true);
  assert.equal(fetch.mock.callCount(),2);
});

test('a truncated student reply cannot be displayed as complete', async t => {
  isolate(t);
  process.env.CLOUDRU_API_KEY = 'test';
  fetch.mock.mockImplementation(async () => answer('Мира почти', 'length'));
  const r = await generate(input({mode:'student', detail:'Хорошо рисует.'}));
  assert.equal(r.isFallback,true);
  assert.equal(r.fallbackReason,'truncated');
  assert.match(r.text,/Мира хорошо рисует\./);
  assert.equal(fetch.mock.callCount(),1);
});

test('liking a module and showing a diploma do not imply speech or initiative', () => {
  const d = input({mode:'student',tone:'warm',length:'detailed',detail:'Хорошо делает презентации. Понравился Python. Осенью показала диплом.'});
  const base = draft.compose(d);
  assert.equal(draft.suspect(base,d),false);
  for (const claim of ['Она сама про это сказала.', 'Это заметно по её последним работам.',
    'Без напоминания.', 'Принесла его сама.', 'Радуюсь за неё.']) {
    assert.equal(draft.suspect(base + ' ' + claim,d),true,claim);
    assert.equal(draft.suspect(base + ' ' + claim,{...d,detail:d.detail + ' ' + claim}),false,claim);
  }
});

test('selected length survives sparse notes, multiple observations and regeneration', () => {
  for (const mode of ['student','lesson','module','group']) {
    for (const [length, target] of [['short',/Два-три предложения/],['standard',/четырёх до шести/],['detailed',/семи до десяти/]]) {
      for (const action of ['generate','regenerate']) {
        const d = input({mode,length,action,detail:'Рисует планеты.'});
        const prompt = handler.buildSystemPrompt(d);
        assert.match(prompt,target);
        assert.doesNotMatch(prompt,/На этом закончи|достаточно поправить|предложениями после приветствия/);
      }
    }
  }
  assert.equal(draft.sparse(input({detail:'Рисует. Поёт. Танцует.'})),false);
});

test('delayed GigaChat 4 response at 30s is accepted once across all lengths', async t => {
  isolate(t);
  process.env.CLOUDRU_API_KEY = 'test';
  t.mock.timers.enable({ apis:['setTimeout','Date'] });
  const result = 'Мира сама нарисовала фон для игры.';
  fetch.mock.mockImplementation((url, opts) => new Promise((resolve,reject) => {
    opts.signal.addEventListener('abort', () => reject(opts.signal.reason));
    setTimeout(() => resolve(answer(result)),30000);
  }));
  for (const length of ['short','standard','detailed']) {
    const task = generate(input({length, detail:result}));
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(30000);
    const r = await task;
    assert.equal(r.isFallback,false);
    assert.equal(r.latencyMs,30000);
    assert.equal(r.text,result);
  }
  assert.equal(fetch.mock.callCount(),3);
});

test('single Cloud.ru call cannot overrun the function budget', async t => {
  isolate(t);
  process.env.CLOUDRU_API_KEY = 'test';
  t.mock.timers.enable({apis:['setTimeout','Date']});
  fetch.mock.mockImplementation((url,opts) => new Promise((resolve,reject) => {
    opts.signal.addEventListener('abort', () => reject(opts.signal.reason));
  }));
  const task = generate(input({length:'detailed',detail:'Рисует.'}));
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(37000);
  const r = await task;
  assert.equal(r.fallbackReason,'timeout');
  assert.equal(r.latencyMs,37000);
  assert.equal(fetch.mock.callCount(),1);
});

test('allow a fuller student report and preserve notes if the model drops most of them', async t => {
  isolate(t);
  process.env.CLOUDRU_API_KEY = 'test';
  const d = input({mode:'student', length:'detailed',
    detail:'Нарисовала планеты. Сделала игру с вопросами о космосе. При первом запуске правильный ответ не засчитывался. Проверила условие и исправила ошибку.'});
  const full = 'Сначала Мира нарисовала планеты. А затем сделала игру с вопросами о космосе.\n\n' +
    'Когда Мира запустила игру в первый раз, оказалось, что один из ответов не засчитывается. Ответ был правильным, но игра его не принимала.\n\n' +
    'Мира вернулась к условию, по которому проверяется ответ. Там и нашлась ошибка. Мира её исправила.';
  assert.equal(draft.suspect(full,d),false);
  assert.equal(draft.losesDetail(full,d),false);
  fetch.mock.mockImplementation(async()=>answer('Мира сделала игру.'));
  const r = await generate(d);
  assert.equal(r.fallbackReason,'incomplete');
  assert.match(r.text,/исправила ошибку/);
  assert.equal(draft.losesDetail('Мира сделала игру.',{...d,length:'short'}),false);
  assert.equal(draft.losesDetail('игру',{...d,action:'edit_selection'}),false);
  assert.equal(draft.losesDetail('Здравствуйте!\n\n👾',d),true);
  assert.equal(draft.losesDetail('Мира рисует.',input({detail:'Рисует.'})),false);
});
