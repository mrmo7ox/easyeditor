const SECONDS_FROM_1904_TO_1970 = 2082844800
const CONTAINER_BOXES = new Set(['moov', 'trak', 'mdia'])
const TIMESTAMP_BOXES = new Set(['mvhd', 'tkhd', 'mdhd'])
const MAX_U32 = 0xffffffff

const readType = (view, offset) => String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3))

function readBoxSize(view, offset, end) {
    const size = view.getUint32(offset)
    if (size === 1) return { size: Number(view.getBigUint64(offset + 8)), headerSize: 16 }
    if (size === 0) return { size: end - offset, headerSize: 8 }
    return { size, headerSize: 8 }
}

function writeTimestamps(view, payloadOffset, seconds) {
    const version = view.getUint8(payloadOffset)
    const fieldsOffset = payloadOffset + 4
    if (version === 1) {
        view.setBigUint64(fieldsOffset, BigInt(seconds))
        view.setBigUint64(fieldsOffset + 8, BigInt(seconds))
    } else if (seconds <= MAX_U32) {
        view.setUint32(fieldsOffset, seconds)
        view.setUint32(fieldsOffset + 4, seconds)
    }
}

function walkBoxes(view, start, end, seconds) {
    let offset = start
    while (offset + 8 <= end) {
        const { size, headerSize } = readBoxSize(view, offset, end)
        if (size < headerSize || offset + size > end) return
        const type = readType(view, offset + 4)
        if (CONTAINER_BOXES.has(type)) walkBoxes(view, offset + headerSize, offset + size, seconds)
        else if (TIMESTAMP_BOXES.has(type)) writeTimestamps(view, offset + headerSize, seconds)
        offset += size
    }
}

export function setIsobmffCreationTime(buffer, date) {
    const seconds = Math.floor(date.getTime() / 1000) + SECONDS_FROM_1904_TO_1970
    if (!Number.isFinite(seconds) || seconds < 0) return buffer
    walkBoxes(new DataView(buffer), 0, buffer.byteLength, seconds)
    return buffer
}
