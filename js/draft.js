// One local formatter for the browser preview and the server fallback.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ReportDraft = api;
})(globalThis, function () {
  'use strict';

  const femaleTags = new Map([
    ['Быстро разобрался в теме', 'Быстро разобралась в теме'],
    ['Выполнил задание самостоятельно', 'Выполнила задание самостоятельно'],
    ['Придумал свою идею', 'Придумала свою идею'],
    ['Аккуратно оформил работу', 'Аккуратно оформила работу'],
    ['Помогал ребятам', 'Помогала ребятам'],
    ['Сам нашёл и исправил ошибку', 'Сама нашла и исправила ошибку'],
    ['Задавал вопросы по делу', 'Задавала вопросы по делу'],
    ['Иногда отвлекался, но задание доделал', 'Иногда отвлекалась, но задание доделала'],
    ['Сначала стеснялся, потом включился в работу', 'Сначала стеснялась, потом включилась в работу'],
    ['Не успел доделать до конца, продолжим дальше', 'Не успела доделать до конца, продолжим дальше'],
    ['Спокойный и доброжелательный', 'Спокойная и доброжелательная'],
    ['Стал увереннее работать самостоятельно', 'Стала увереннее работать самостоятельно'],
    ['Стал увереннее', 'Стала увереннее'],
    ['Стал внимательнее', 'Стала внимательнее'],
    ['Начал проявлять инициативу', 'Начала проявлять инициативу'],
    ['Стал чаще задавать вопросы', 'Стала чаще задавать вопросы'],
    ['Заметно улучшил качество работ', 'Заметно улучшила качество работ']
  ]);

  function adaptTagGender(tag, female) {
    return (female && femaleTags.get(tag)) || tag;
  }

  function greeting(input) {
    if (input.greeting === 'none') return '';
    if (input.greeting === 'custom' && input.customGreeting) return input.customGreeting;
    const start = { dobry_den: 'Добрый день', dobry_vecher: 'Добрый вечер' }[input.greeting] || 'Здравствуйте';
    return start + (input.mode === 'group' ? ', уважаемые родители!' : '!');
  }

  const upper = s => s.charAt(0).toUpperCase() + s.slice(1);
  const lower = s => s.charAt(0).toLowerCase() + s.slice(1);
  function sentence(text) {
    const t = text.trim();
    if (!t) return '';
    return upper(t) + (/[.!?…]$|\p{Extended_Pictographic}\uFE0F?$|https?:\/\/\S+$/iu.test(t) ? '' : '.');
  }

  function sparse(input) {
    const count = input.mode === 'group' ? input.groupTags.length :
      input.positiveTags.length + input.nuanceTags.length;
    const notes = [input.topic, input.detail, input.tools, input.projectName, input.module,
      input.action === 'regenerate' && (input.usePreviousFacts || input.manualSource) ? input.previousText : '']
      .filter(Boolean).join('\n');
    const parts = notes.split(/[.!?;\n]+/).filter(part => part.trim());
    return count + parts.length < 3 && notes.length < 115;
  }

  function reward(value) {
    const n = Number(value);
    const ending = n % 100 >= 11 && n % 100 <= 14 ? 'ов' :
      n % 10 === 1 ? '' : [2,3,4].includes(n % 10) ? 'а' : 'ов';
    return 'За занятие начислено ' + value + ' киберон' + ending + '.';
  }

  function studentNotes(input, name) {
    const points = input.detail.trim().split(/\n+|(?<=[.!?…])\s+(?=[А-ЯЁA-Z])/u)
      .map(line => line.replace(/^\s*[-•]\s+/, '').trim()).filter(Boolean);
    const lines = [];
    const female = input.gender === 'female';
    const verbs = /^(?:любит|обожает|старается|сама?|помог(?:ла)?|придумала?|создала?|наш[её]л|нашла|сделала?|показала?|собрала?|закончила?|нарисовала?|занимается|научил(?:ся|ась)|впервые|стала?|помогает|зада[её]т|делает|умеет|рисует|разбирается|выполняет)(?=\s|[.!?]|$)/i;
    points.forEach((point, index) => {
      let line = point;
      if (/^(?:очень |особенно )?(?:понравил(?:ся|ась|ось|ись)|нравится|нравятся)\s/i.test(line)) {
        line = (female ? 'Ей' : 'Ему') + ' ' + lower(line);
      } else if (index === 0 && name && verbs.test(line.replace(/^(?:хорошо|здорово|классно|легко|отлично|круто)\s+/i, ''))) {
        line = name + ' ' + lower(line);
      }
      const memory = /^(?:летом|зимой|осенью|весной|однажды|помню|как-то|в прошлом|недавно|на прошлой)\s/i.test(line);
      if (memory && /(?:встретил[аи]?|показал[аи]?|рассказал[аи]?|прин[её]с|принесла)\s/i.test(line) &&
          input.tone === 'warm' && !/^помню/i.test(line)) {
        line = 'Помню, ' + lower(line);
      }
      if (!lines.length || memory || index % 2 === 0 || lines.at(-1).length > 160) lines.push(sentence(line));
      else lines[lines.length - 1] += ' ' + sentence(line);
    });
    return lines.join('\n\n');
  }

  function compose(input) {
    const group = input.mode === 'group';
    const name = group ? '' : upper(input.studentName || '');
    const female = input.gender === 'female';
    const lines = [];
    const detail = (input.detail || '').trim();
    const topic = input.mode === 'student' || group ? '' : (input.topic || '').trim();
    const subject = (input.module || '').trim();
    const intro = greeting(input);
    const tags = group ? input.groupTags : [...input.positiveTags, ...input.nuanceTags];
    const includes = value => value && detail.toLowerCase().includes(value.toLowerCase());

    if (group) {
      const course = subject ? ' «' + subject + '»' : '';
      const occasions = {
        module_start: 'Начинаем с ребятами новый модуль' + course + '!',
        module_end: 'Мы с ребятами завершили модуль' + course + '.',
        open_lesson_prep: 'С ребятами готовимся к открытому занятию.',
        open_lesson_summary: 'Спасибо всем, кто пришёл на открытое занятие!',
        thanks: 'Большое спасибо за вашу поддержку!',
        greeting: 'Приятно познакомиться!',
        certificates: 'Поздравляю ребят с получением наград!',
        congrats: 'Поздравляю вас и ребят!',
        holiday: 'С праздником, дорогие родители!'
      };
      if (input.groupOccasion === 'greeting') {
        occasions.greeting = input.tutorGender === 'male' ? 'Рад знакомству!' :
          input.tutorGender === 'female' ? 'Рада знакомству!' : 'Приятно познакомиться!';
      }
      const introNeeded = !detail || (['module_start','module_end'].includes(input.groupOccasion) && subject && !includes(subject))
        || (input.groupOccasion === 'open_lesson_summary' && !/спасибо|благодар/i.test(detail))
        || (input.groupOccasion === 'certificates' && !/поздрав/i.test(detail));
      if (introNeeded && occasions[input.groupOccasion]) lines.push(occasions[input.groupOccasion]);
    } else if (input.mode !== 'student') {
      if (subject && !includes(subject) && !topic.toLowerCase().includes(subject.toLowerCase())) {
        lines.push(input.mode === 'module' ? 'Завершили с ребятами модуль «' + subject + '».' :
          'Сегодня с ребятами занимались по модулю «' + subject + '».');
      }
      if (topic && !includes(topic) && !(detail && /^открытое занятие[.!]?$/i.test(topic))) {
        const heading = /^(открытое занятие|урок|занятие|введение|основы|работа|создание|знакомство|разработка|повторение|изучение)(?:\s|$)/i.test(topic);
        if (!(/открытое занятие/i.test(topic) && /открытом занятии/i.test(detail))) {
          lines.push(sentence(heading ? (input.mode === 'module' ? 'Тема модуля' : 'Тема занятия') + ' - ' + lower(topic) : topic));
        }
      }
      if (input.mode === 'module' && input.projectName && !includes(input.projectName)) lines.push('Итоговый проект - «' + input.projectName + '».');
      if (input.tools && !includes(input.tools) && !topic.includes(input.tools)) lines.push(sentence('В работе использовали ' + input.tools));
    }

    if (input.mode === 'student' && detail) {
      lines.push(studentNotes(input, name));
    } else if (detail) {
      const needsName = name && !includes(name) &&
        /^(сам[а]?|помог(?:ла)?|придумал[а]?|наш[её]л|нашла|сделал[а]?|показал[а]?|закончил[а]?|научил(?:ся|ась)|впервые|долго|сначала|стал[а]?|сегодня впервые)\s/i.test(detail);
      let observation = needsName ? name + ' ' + lower(detail) : detail;
      if (!group && /^открытое занятие[.!]?$/i.test(topic) && !/открыт\p{L}* заняти/iu.test(detail)) {
        observation = 'На открытом занятии ' + (name && observation.startsWith(name) ? observation : lower(observation));
      }
      if (!group && name && observation.includes(name)) {
        observation = observation.replace(/([.!?])\s+Сам придумал тему[.!]?$/i, '$1 Тему он придумал сам' + (input.tone === 'warm' ? '!' : '.'))
          .replace(/([.!?])\s+Сама придумала тему[.!]?$/i, '$1 Тему она придумала сама' + (input.tone === 'warm' ? '!' : '.'));
      }
      lines.push(sentence(observation));
    }
    const unique = [...new Set(tags.map(t => adaptTagGender(t, female)))].filter(t => !includes(t));
    const selected = input.length === 'detailed' ? unique : unique.slice(0, input.length === 'short' ? 2 : 5);
    const clauses = selected.map((tag, index) => {
      if (input.mode === 'student' && (/^(ему|ей|он|она|у него|у неё|у нее)\s/i.test(tag) ||
          (name && tag.toLowerCase().startsWith(name.toLowerCase() + ' ')))) return sentence(tag);
      if (group || !name || /^(иногда сложно|требуется больше|хороший рабочий)/i.test(tag)) return sentence(tag);
      const who = index === 0 ? name : female ? 'Она' : 'Он';
      return sentence(who + ' ' + lower(tag));
    });
    if (clauses.length === 2 && clauses[0].startsWith(name + ' ') && !group && name && !input.nuanceTags.length &&
        clauses[1].startsWith(female ? 'Она ' : 'Он ')) {
      const second = clauses[1].slice(female ? 4 : 3);
      lines.push(clauses[0].replace(/[.]$/, '') + ' и ' + second);
    } else if (clauses.length) {
      const size = input.length === 'detailed' ? 2 : clauses.length;
      for (let i = 0; i < clauses.length; i += size) lines.push(clauses.slice(i, i + size).join(' '));
    }
    if (!lines.some(Boolean)) return '';
    if (intro && !lines.find(Boolean).startsWith(intro) && !/^(?:добрый (?:день|вечер)|здравствуйте|доброе утро|уважаемые родители)/i.test(lines.find(Boolean))) {
      lines.unshift(intro + (input.emojiMode === 'moderate' && input.tone === 'warm' && input.greeting !== 'custom' ? ' 😊' : ''));
    }
    if (!group && input.mode !== 'student' && input.kiberons && !/киберон/i.test(detail)) lines.push(reward(input.kiberons));
    if (input.projectLink && !includes(input.projectLink)) lines.push(input.projectLink);
    return lines.filter(Boolean).join('\n\n');
  }

  // The editing endpoint can remove salutations and sentence endings.
  // Never apply paragraph formatting to manual edits or selected fragments.
  function formatStudent(text, input) {
    if (input.mode !== 'student' || !['generate', 'regenerate'].includes(input.action)) return text;
    let intro = greeting(input);
    if (input.emojiMode === 'none') intro = intro.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').trim();
    let body = text.trim();
    if (input.greeting === 'custom' && intro && body.startsWith(intro)) body = body.slice(intro.length).trim();
    else body = body.replace(/^(?:здравствуйте|добрый день|доброе утро|добрый вечер)(?!\p{L})[!.,]?\s*/iu, '');
    const emoji = body.match(/^(?:\p{Extended_Pictographic}\uFE0F?)+/u)?.[0] || '';
    if (emoji) body = body.slice(emoji.length).trim();
    const hello = intro && emoji && input.emojiMode !== 'none' && !intro.includes(emoji) ? intro + ' ' + emoji : intro;
    const lines = body.split(/\n+/).map(line => line.trim()).filter(Boolean);
    if (!lines.length) return '';
    return [hello, ...lines.map(sentence)].filter(Boolean).join('\n\n');
  }

  // Compare substantive words, ignoring salutations, links and emoji.
  // Very compressed summaries can otherwise replace a much richer draft.
  function losesDetail(text, input) {
    if (!['generate', 'regenerate'].includes(input.action)) return false;
    const words = value => (value.replace(/https?:\/\/\S+/gi, '').match(/[\p{L}\d]+/gu) || []).length;
    const tags = input.mode === 'group' ? input.groupTags : [...input.positiveTags, ...input.nuanceTags];
    const notes = [input.topic, input.detail, input.projectName, input.tools, ...tags].join(' ');
    const sourceWords = Math.max(words(notes), (input.usePreviousFacts || input.manualSource) ? words(input.previousText || '') : 0);
    const intro = greeting(input);
    const count = words(intro && text.startsWith(intro) ? text.slice(intro.length) : text);
    if (!count) return true;
    if (input.length === 'short' || sourceWords < 14) return false;
    return input.length === 'detailed' ? count < Math.min(42, sourceWords * 0.7)
      : count < Math.min(22, sourceWords * 0.4);
  }

  // Check only clear, common mismatches. Other wording stays the tutor's choice.
  function suspect(text, input) {
    if (!text || /<think>|:::writing|<user_data>|<draft_text>/i.test(text)) return true;
    if (input.action === 'edit' || input.action === 'edit_selection') return false;
    const group = input.mode === 'group';
    const source = [input.detail, input.topic, input.module, input.projectName, input.tools, input.customGreeting,
      input.action === 'regenerate' && (input.usePreviousFacts || input.manualSource) ? input.previousText : '',
      ...(group ? input.groupTags : [...input.positiveTags, ...input.nuanceTags])].join(' ');
    if (input.mode === 'student') {
      const content = text.replace(/https?:\/\/\S+/gi, '');
      const material = source.trim();
      // Allow space for a narrative in detailed reports. Unsupported claims
      // are checked below regardless of the requested length.
      const ceiling = { short: 360, standard: 720, detailed: 1400 }[input.length] || 720;
      if (material && content.length > Math.max(ceiling, material.length * 2.5 + 160)) return true;
      for (const pattern of [
        /(?:это|представляет собой)\s+(?:язык|среда|платформа|редактор)|язык программирования, (?:на котором|который)/i,
        /превраща\p{L}* в живые|ожива\p{L}* на экране|(?:не просто|не только) .{1,100},? (?:а|но) /iu,
        /прин[её]с/i, /достал[аи]?(?!\p{L})/iu, /развернул/i,
        /не дожидаясь|глаза (?:загорелись|горели)|с гордостью|куда посмотрит/i,
        /(?:прин[её]с|принесла).{1,55}в разговор|это говорит о том|за этим стоит/i,
        /самостоятельно (?:разобрал|решил|сделал)|без (?:чьей-либо )?помощи/i
      ]) {
        if (pattern.test(content) && !pattern.test(source)) return true;
      }
      // Attributions are separate facts even if the sentence starts with a
      // supported observation (e.g. liking a module vs saying so unprompted).
      const attributionChecks = [
        [/(?:сказал|говорил|рассказывал|рассказал|поделил(?:ся|ась)|признал(?:ся|ась)|упомянул|по (?:его|е[её]) словам)/i, /сказ|говор|делил[ас]|признал|упомянул|словам/i],
        [/(?:без напоминани|напоминать не пришлось|не пришлось напоминать|напомнил[аи]? не сразу)/i, /напомин|напомнил/i],
        [/(?:по (?:его |е[её] )?(?:последн|недавн|новым|другим)|в (?:его |е[её] )?последних работах)/i, /последн|недавн|новым|другим/i],
        [/(?:радуюсь|очень рад[а ]|горжусь|меня (?:это )?порадовало|мне (?:очень )?приятно)/i, /раду|рад[а ]|горжусь|порадова|приятно/i]
      ];
      if (attributionChecks.some(([claim, evidence]) => claim.test(content) && !evidence.test(source))) return true;
      const anchors = source.replace(/https?:\/\/\S+/gi, '').match(/(?:python|scratch|roblox|unity|figma|blender|диплом|грамот(?!н)|презентаци|сертификат|олимпиад|макет|комикс)/ig) || [];
      if (input.length !== 'short' && anchors.some(word => !content.toLowerCase().includes(word.toLowerCase()))) return true;
    }
    const tests = [
      [/без (?:единой )?подсказки|без подсказок|не ждал[аи]? подсказ|без моей помощи|не переспрашивал|без долгих объяснений/i, /подсказ|самостоятельно|без .*помощ|переспрашивал|объясн/i],
      [/держал(?:ся|ась) уверенно|уверенно (?:выступ|держ|дов[её]л)|с уверенностью/i, /уверен/i],
      [/с удовольствием|видно,? что .{0,30}интересно|глаза загорелись/i, /удовольств|интерес|загорел/i],
      [/(?:на следующем занятии|в следующий раз|будем продолжать|продолжим на следующ)/i, /следующ|продолж|планиру|дальше/i]
    ];
    if (!group && tests.some(([claim, evidence]) => claim.test(text) && !evidence.test(source))) return true;
    const times = text.match(/(?<!\d)(?:[01]?\d|2[0-3]):[0-5]\d/g) || [];
    if (times.some(time => !source.includes(time))) return true;
    const stated = text.match(/(\d+)\s*киберон/i);
    if (stated && stated[1] !== String(input.kiberons) && !source.includes(stated[0])) return true;
    return false;
  }

  return { compose, sparse, adaptTagGender, greeting, reward, suspect, formatStudent, losesDetail };
});
