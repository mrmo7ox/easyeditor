import { useCallback, useRef } from 'react'

/**
 * useResize - creates a drag-to-resize handler
 * @param {object} opts
 * @param {function} opts.onResize - called with delta (positive = grow)
 * @param {'horizontal'|'vertical'} opts.direction
 * @param {number} [opts.min] - minimum size in px
 * @param {number} [opts.max] - maximum size in px
 */
export default function useResize({ onResize, direction = 'horizontal', min = 100, max = 2000 }) {
    const startRef = useRef(null)

    const onMouseDown = useCallback((e) => {
        e.preventDefault()
        e.stopPropagation()
        
        const startPos = direction === 'horizontal' ? e.clientX : e.clientY

        const onMouseMove = (evt) => {
            const currentPos = direction === 'horizontal' ? evt.clientX : evt.clientY
            const delta = currentPos - startPos
            onResize(delta, startPos, currentPos)
        }

        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove)
            document.removeEventListener('mouseup', onMouseUp)
            document.body.style.cursor = ''
            document.body.style.userSelect = ''
        }

        document.body.style.cursor = direction === 'horizontal' ? 'col-resize' : 'row-resize'
        document.body.style.userSelect = 'none'
        document.addEventListener('mousemove', onMouseMove)
        document.addEventListener('mouseup', onMouseUp)
    }, [onResize, direction])

    return { onMouseDown }
}

