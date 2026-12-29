'use strict';

const { adaptTagGender, compose } = require('../../js/draft.js');

function buildSelectionFallback(input) {
  const raw = String(input.selectionText || '').trim();
  if (!raw) return '';
  if (input.editAction === 'shorten') {
    const firstSentence = raw.split(/(?<=[.!?])\s+/)[0];
    return firstSentence || raw;
  }
  if (input.editAction === 'more_restrained' || input.editAction === 'less_praise') {
    return raw.replace(/!+/g, '.').replace(/(?<!\p{L})(невероятно|потрясающе|блестяще|идеально)\s+/giu, '');
  }
  return raw;
}

function buildEditFallback(input) {
  const base = String(input.draftText || '').trim();
  if (!base) return '';

  if (input.editAction === 'fix_errors') {
    return base.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1');
  }
  if (input.editAction === 'shorten') {
    const sentences = base.split(/(?<=[.!?])\s+/).filter(Boolean);
    return sentences.slice(0, Math.max(2, Math.ceil(sentences.length * 0.65))).join(' ');
  }
  if (input.editAction === 'more_restrained' || input.editAction === 'less_praise') {
    return base.replace(/!+/g, '.');
  }
  return base;
}

function buildFallbackReport(input, sanitizeFn) {
  const text = input.action === 'edit_selection' ? buildSelectionFallback(input)
    : input.action === 'edit' ? buildEditFallback(input) : compose(input);
  return sanitizeFn ? sanitizeFn(text, input.emojiMode) : text;
}

function buildLocalStyleProfile(samplesText) {
  const raw = String(samplesText || '').trim();
  const blocks = raw.split(/\n\s*---+\s*\n|\n{3,}/).map((b) => b.trim()).filter(Boolean);
  const sentences = raw.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const words = raw.split(/\s+/).filter(Boolean);
  const avgWordsPerSentence = sentences.length > 0 ? Math.round(words.length / sentences.length) : 10;

  const emojiMatches = raw.match(/\p{Extended_Pictographic}/gu) || [];
  const exclamMatches = raw.match(/!/g) || [];
  const hasVy = /(?:^|[^\p{L}])(вы|вам|вас|ваш|вашего|вашей|уважаемые)(?!\p{L})/iu.test(raw);
  const greetingsFound = [];
  if (/здравствуйте/i.test(raw)) greetingsFound.push('Здравствуйте!');
  if (/добрый день/i.test(raw)) greetingsFound.push('Добрый день!');
  if (/добрый вечер/i.test(raw)) greetingsFound.push('Добрый вечер!');
  if (/привет/i.test(raw)) greetingsFound.push('Привет!');

  const paragraphs = raw.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  const avgParagraphLen = paragraphs.length > 0 ? Math.round(raw.length / paragraphs.length) : raw.length;

  return {
    formality: hasVy ? 'Вежливая на "Вы", без канцелярита' : 'Дружелюбная и простая',
    addressing: hasVy ? 'Уважительное обращение к родителям на "Вы"' : 'Прямое дружелюбное обращение',
    greetings: greetingsFound.length > 0 ? greetingsFound.join(', ') : 'Спокойное короткое приветствие или сразу к делу',
    closings: 'Короткое естественное завершение без шаблонных лозунгов',
    sentenceLength:
      avgWordsPerSentence <= 9
        ? `Короткие фразы (в среднем около ${avgWordsPerSentence} слов)`
        : avgWordsPerSentence <= 15
        ? `Средняя длина предложений (около ${avgWordsPerSentence} слов)`
        : `Развёрнутые предложения (около ${avgWordsPerSentence} слов)`,
    paragraphSize: avgParagraphLen <= 140 ? 'Короткие абзацы по 1-2 предложения' : 'Средние абзацы по 2-4 предложения',
    vocabulary: 'Живой современный русский без официальных штампов',
    emotionality:
      exclamMatches.length / Math.max(1, blocks.length) > 2
        ? 'Тёплая, выразительная подача'
        : 'Спокойная, умеренно доброжелательная подача',
    emojiUsage:
      emojiMatches.length === 0
        ? 'Без эмодзи'
        : emojiMatches.length <= blocks.length * 2
        ? 'Умеренно, 1-2 эмодзи на сообщение'
        : 'Регулярно использует спокойные эмодзи для акцентов',
    signaturePhrases: 'Естественные разговорные связки, опора на конкретные факты',
    colloquialism: 'Естественная разговорная речь без сленга',
    praiseStyle: 'Конкретная и спокойная похвала за реальные действия',
    difficultyStyle: 'Тактичное и прямое описание рабочих моментов без ярлыков',
    summary: `Спокойная живая манера преподавателя: ${
      avgWordsPerSentence <= 11 ? 'короткие понятные фразы' : 'плавные развёрнутые фразы'
    }, ${emojiMatches.length === 0 ? 'без эмодзи' : 'умеренные эмодзи'}, акцент на фактах.`
  };
}

module.exports = {
  adaptTagGender,
  buildFallbackReport,
  buildLocalStyleProfile
};
