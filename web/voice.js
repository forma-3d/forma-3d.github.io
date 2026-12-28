// Ввод голосом. Речь распознаёт служба браузера, в Chrome это Google: ключ не нужен, звук мы сами не храним.
const Engine = () => window.SpeechRecognition || window.webkitSpeechRecognition;
export const voiceSupported = () => !!Engine();

const ERRORS = {
  'not-allowed': 'Нет доступа к микрофону. Разрешите его: значок слева от адреса или в заголовке окна.',
  'service-not-allowed': 'Этот браузер не даёт распознавать речь. Откройте Forma в Google Chrome.',
  'audio-capture': 'Микрофон не найден. Проверьте, что он подключён и включён.',
  network: 'Не получилось связаться со службой распознавания речи. Проверьте интернет.',
  'no-speech': 'Ничего не слышно. Проверьте микрофон и попробуйте ещё раз.',
  'language-not-supported': 'Браузер не умеет распознавать русскую речь.',
};

export class Voice {
  /** ontext(текст) по ходу речи, onstate(слушаем), onerror(сообщение) */
  constructor({ ontext, onstate, onerror }) { Object.assign(this, { ontext, onstate, onerror }); }
  get active() { return !!this.rec; }
  start(before = '') {
    if (this.rec) return;
    const rec = new (Engine())(), base = before.trim() ? `${before.trimEnd()} ` : '';
    Object.assign(rec, { lang: 'ru-RU', continuous: true, interimResults: true });
    rec.onresult = e => {
      if (this.rec !== rec) return;
      const said = [...e.results].map(r => r[0].transcript.trim()).filter(Boolean).join(' ');
      this.ontext(base + (base ? said : said.charAt(0).toUpperCase() + said.slice(1)));
    };
    rec.onerror = e => { if (this.rec === rec && e.error !== 'aborted') this.onerror(ERRORS[e.error] || `Голосовой ввод не сработал (${e.error}).`); };
    rec.onend = () => { if (this.rec === rec) { this.rec = null; this.onstate(false); } };
    this.rec = rec;
    try { rec.start(); this.onstate(true); } catch (e) { this.rec = null; this.onstate(false); this.onerror(`Голосовой ввод не запустился: ${e.message}`); }
  }
  /** Закончить и дождаться последних слов. */
  stop() { this.rec?.stop(); }
  /** Закончить сразу, ничего больше не вписывать. */
  cancel() { const rec = this.rec; if (!rec) return; this.rec = null; rec.abort(); this.onstate(false); }
}
