/**
 * Shared constants for Whisper-based caption/subtitle generation UI,
 * used by TopMenuBar, ShortcutsModal, and the Caption Studio tabs.
 */

export const WHISPER_MODELS = [
    { id: 'Xenova/whisper-tiny.en',  size: '~75MB',  label: 'Whisper Tiny (English, Fastest)',       desc: 'English only, fastest' },
    { id: 'Xenova/whisper-base.en',  size: '~145MB', label: 'Whisper Base (English, Balanced)',       desc: 'English only, more accurate' },
    { id: 'Xenova/whisper-small.en', size: '~465MB', label: 'Whisper Small (English, Most Accurate)', desc: 'English only, most accurate of English set' },
    { id: 'Xenova/whisper-tiny',     size: '~75MB',  label: 'Whisper Tiny (Multilingual)',            desc: 'Multilingual' },
    { id: 'Xenova/whisper-base',     size: '~145MB', label: 'Whisper Base (Multilingual)',            desc: 'Multilingual' },
]

export const FONT_FAMILIES = [
    'Arial',
    'Inter',
    'Montserrat',
    'Roboto',
    'Poppins',
    'Open Sans',
    'Lato',
    'Oswald',
    'Playfair Display',
    'Impact',
    'Georgia',
    'Times New Roman',
    'Courier New',
    'Trebuchet MS',
    'Verdana',
    'Comic Sans MS'
]
