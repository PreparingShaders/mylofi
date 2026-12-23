
import { renderMethods } from './profile/render.js';
import { personaMethods } from './profile/persona.js';
import { anthroMethods } from './profile/anthro.js';
import { feedbackMethods } from './profile/feedback.js';
import { telegramMethods } from './profile/telegram.js';

export { THEME_OPTION_BASE, THEME_OPTION_ACTIVE, THEME_OPTION_IDLE } from './profile/helpers.js';

export const Profile = {
    app: null,
    user: null,
    _anthroState: null,
    _anthroClosing: null,
    _telegramState: null,
    _telegramPollTimer: null,
    _telegramBusy: false,
};

Object.assign(Profile, renderMethods, personaMethods, anthroMethods, feedbackMethods, telegramMethods);