export const METADATA_PROFILES = [
    { id: 'standard', label: 'Standard tags' },
    { id: 'phone', label: 'Phone camera (QuickTime)' },
]

export const PHONE_DEVICES = [
    { id: 'iphone-16-pro-max', make: 'Apple', model: 'iPhone 16 Pro Max', software: '18.1' },
    { id: 'iphone-16-pro', make: 'Apple', model: 'iPhone 16 Pro', software: '18.1' },
    { id: 'iphone-16', make: 'Apple', model: 'iPhone 16', software: '18.1' },
    { id: 'iphone-15-pro-max', make: 'Apple', model: 'iPhone 15 Pro Max', software: '17.6.1' },
    { id: 'iphone-15-pro', make: 'Apple', model: 'iPhone 15 Pro', software: '17.6.1' },
    { id: 'iphone-15', make: 'Apple', model: 'iPhone 15', software: '17.6.1' },
    { id: 'iphone-14-pro', make: 'Apple', model: 'iPhone 14 Pro', software: '17.6.1' },
    { id: 'iphone-13', make: 'Apple', model: 'iPhone 13', software: '17.6.1' },
]

export const DEFAULT_PHONE_DEVICE_ID = 'iphone-16-pro'

export const METADATA_TEXT_FIELDS = [
    { id: 'title', label: 'Title', maxLength: 200 },
    { id: 'description', label: 'Description', maxLength: 2000, multiline: true },
    { id: 'keywords', label: 'Keywords', maxLength: 500, placeholder: 'comma, separated, tags' },
    { id: 'author', label: 'Author', maxLength: 200 },
    { id: 'copyright', label: 'Copyright', maxLength: 200 },
    { id: 'comment', label: 'Comment', maxLength: 1000 },
]

const DEVICE_FIELD_LIMIT = 100
const QUICKTIME_PREFIX = 'com.apple.quicktime.'

const cleanText = (value, maxLength) => (typeof value === 'string' ? value.trim().slice(0, maxLength) : '')

const toFiniteInRange = (value, min, max) => {
    if (value === '' || value === null || value === undefined) return null
    const number = Number(value)
    return Number.isFinite(number) && number >= min && number <= max ? number : null
}

export function normalizeExportMetadata(input) {
    if (!input || typeof input !== 'object') return null
    const metadata = { profile: input.profile === 'phone' ? 'phone' : 'standard' }
    METADATA_TEXT_FIELDS.forEach(({ id, maxLength }) => {
        metadata[id] = cleanText(input[id], maxLength)
    })
    const date = input.creationDate ? new Date(input.creationDate) : null
    metadata.creationDate = date && !Number.isNaN(date.getTime()) ? date.toISOString() : ''
    metadata.latitude = toFiniteInRange(input.latitude, -90, 90)
    metadata.longitude = toFiniteInRange(input.longitude, -180, 180)
    metadata.altitude = toFiniteInRange(input.altitude, -1000, 100000)
    const preset = PHONE_DEVICES.find((device) => device.id === input.deviceId)
    metadata.deviceId = preset ? preset.id : 'custom'
    metadata.make = preset ? preset.make : cleanText(input.make, DEVICE_FIELD_LIMIT)
    metadata.model = preset ? preset.model : cleanText(input.model, DEVICE_FIELD_LIMIT)
    metadata.software = cleanText(input.software, DEVICE_FIELD_LIMIT) || preset?.software || ''
    metadata.cameraFileName = input.cameraFileName === true
    return metadata
}

export function hasLocation(metadata) {
    return metadata.latitude !== null && metadata.longitude !== null
}

const signedFixed = (value, integerDigits, decimals) => {
    const sign = value < 0 ? '-' : '+'
    const [whole, fraction] = Math.abs(value).toFixed(decimals).split('.')
    return `${sign}${whole.padStart(integerDigits, '0')}.${fraction}`
}

export function formatIso6709(latitude, longitude, altitude) {
    const altitudePart = altitude !== null && altitude !== undefined ? signedFixed(altitude, 3, 3) : ''
    return `${signedFixed(latitude, 2, 4)}${signedFixed(longitude, 3, 4)}${altitudePart}/`
}

export function formatQuickTimeDate(date) {
    const pad = (value) => String(Math.abs(value)).padStart(2, '0')
    const offset = -date.getTimezoneOffset()
    const offsetSign = offset >= 0 ? '+' : '-'
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${offsetSign}${pad(Math.trunc(offset / 60))}${pad(offset % 60)}`
}

export const resolveDate = (metadata, now) => (metadata.creationDate ? new Date(metadata.creationDate) : now)

const withoutEmpty = (record) => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== '' && value !== null && value !== undefined))

function buildPhoneTags(metadata, now) {
    const raw = withoutEmpty({
        [`${QUICKTIME_PREFIX}make`]: metadata.make,
        [`${QUICKTIME_PREFIX}model`]: metadata.model,
        [`${QUICKTIME_PREFIX}software`]: metadata.software,
        [`${QUICKTIME_PREFIX}creationdate`]: formatQuickTimeDate(resolveDate(metadata, now)),
        [`${QUICKTIME_PREFIX}location.ISO6709`]: hasLocation(metadata) ? formatIso6709(metadata.latitude, metadata.longitude, metadata.altitude) : '',
        [`${QUICKTIME_PREFIX}title`]: metadata.title,
        [`${QUICKTIME_PREFIX}description`]: metadata.description,
        [`${QUICKTIME_PREFIX}keywords`]: metadata.keywords,
        [`${QUICKTIME_PREFIX}author`]: metadata.author,
        [`${QUICKTIME_PREFIX}copyright`]: metadata.copyright,
        [`${QUICKTIME_PREFIX}comment`]: metadata.comment,
    })
    return { metadataFormat: 'mdta', tags: { raw } }
}

function buildStandardTags(metadata, container, now) {
    const tags = withoutEmpty({
        title: metadata.title,
        description: metadata.description,
        artist: metadata.author,
        comment: metadata.comment,
    })
    tags.date = resolveDate(metadata, now)
    const raw = container === 'webm'
        ? withoutEmpty({ KEYWORDS: metadata.keywords, COPYRIGHT: metadata.copyright })
        : withoutEmpty({
            desc: metadata.description,
            keyw: metadata.keywords,
            cprt: metadata.copyright,
            '©xyz': hasLocation(metadata) ? formatIso6709(metadata.latitude, metadata.longitude, metadata.altitude) : '',
        })
    if (Object.keys(raw).length > 0) tags.raw = raw
    return { metadataFormat: container === 'webm' ? null : 'mdir', tags }
}

export function buildMetadataTags(metadata, container, now = new Date()) {
    if (!metadata) return null
    if (metadata.profile === 'phone' && container !== 'webm') return buildPhoneTags(metadata, now)
    return buildStandardTags(metadata, container, now)
}

export function cameraStyleFileName(extension, random = Math.random) {
    const number = String(1000 + Math.floor(random() * 9000))
    return `IMG_${number}.${extension.toUpperCase()}`
}

const REUSABLE_METADATA_KEYS = ['profile', 'deviceId', 'make', 'model', 'software', 'cameraFileName', 'author', 'copyright']

export function reusableMetadata(metadata) {
    if (!metadata || typeof metadata !== 'object') return null
    return Object.fromEntries(REUSABLE_METADATA_KEYS.filter((key) => metadata[key] !== undefined).map((key) => [key, metadata[key]]))
}

export const PHONE_CAMERA_PRESET_METADATA = { profile: 'phone', deviceId: DEFAULT_PHONE_DEVICE_ID, cameraFileName: true }
