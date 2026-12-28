/**
 * Tailwind is compiled ahead of time by scripts/build_frontend.mjs.
 *
 * Keep this config in sync with the classes used by the shell and JS modules.
 * The previous runtime browser build configured the same theme from an inline
 * script in static/index.template.html.
 */
module.exports = {
    darkMode: 'class',
    content: [
        './static/index.template.html',
        './static/js/**/*.js',
        '!./static/js/telegram-web-app.js',
    ],
    safelist: [
        // Some utility classes are assembled at runtime (progressRing colors).
        'text-primary-600',
        'dark:text-zinc-200',
        'text-surface-300',
        'dark:text-zinc-800',
    ],
    theme: {
        extend: {
            colors: {
                primary: {
                    50: '#fafafa',
                    100: '#f4f4f5',
                    200: '#e4e4e7',
                    300: '#d4d4d8',
                    400: '#a1a1aa',
                    500: '#71717a',
                    600: '#27272a',
                    700: '#18181b',
                    800: '#09090b',
                    900: '#000000',
                },
                surface: {
                    50: '#fafafa',
                    100: '#f4f4f5',
                    200: '#e4e4e7',
                    300: '#d4d4d8',
                    400: '#a1a1aa',
                    500: '#71717a',
                    600: '#52525b',
                    700: '#3f3f46',
                    800: '#27272a',
                    900: '#18181b',
                },
            },
            fontFamily: {
                sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
            },
            spacing: {
                'safe-bottom': 'env(safe-area-inset-bottom)',
                'safe-top': 'env(safe-area-inset-top)',
            },
        },
    },
};
