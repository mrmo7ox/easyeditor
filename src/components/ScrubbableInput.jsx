import React, { useState, useRef, useEffect } from 'react';

export default function ScrubbableInput({ value, onChange, className = '', suffix = '' }) {
    const [isEditing, setIsEditing] = useState(false);
    const [tempValue, setTempValue] = useState(value);
    const inputRef = useRef(null);

    // Sync external value when not editing
    useEffect(() => {
        if (!isEditing) setTempValue(value);
    }, [value, isEditing]);

    const handleMouseDown = (e) => {
        if (isEditing) return;
        e.preventDefault();
        
        const startX = e.clientX;
        const startValue = Number(value) || 0;
        // Shift key multiplies drag speed by 10
        const multiplier = e.shiftKey ? 10 : 1;

        const onMouseMove = (evt) => {
            const deltaX = evt.clientX - startX;
            // 1 pixel = 1 unit of change
            let newValue = startValue + (deltaX * multiplier);
            
            // Round to 1 decimal place to avoid float precision issues
            newValue = Math.round(newValue * 10) / 10;
            
            onChange(newValue);
        };

        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    };

    const handleDoubleClick = () => {
        setIsEditing(true);
        setTempValue(value);
    };

    const handleSubmit = () => {
        setIsEditing(false);
        const parsed = parseFloat(tempValue);
        if (!isNaN(parsed)) {
            onChange(parsed);
        } else {
            setTempValue(value);
        }
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter') {
            handleSubmit();
        } else if (e.key === 'Escape') {
            setIsEditing(false);
            setTempValue(value);
        }
    };

    if (isEditing) {
        return (
            <input
                ref={inputRef}
                type="number"
                className={`outline-none bg-ae-active text-white rounded px-1 ${className}`}
                value={tempValue}
                onChange={(e) => setTempValue(e.target.value)}
                onBlur={handleSubmit}
                onKeyDown={handleKeyDown}
                autoFocus
            />
        );
    }

    return (
        <span 
            className={`cursor-ew-resize hover:text-white transition-colors select-none ${className}`}
            onMouseDown={handleMouseDown}
            onDoubleClick={handleDoubleClick}
        >
            {Number(value).toFixed(1).replace('.0', '')}
        </span>
    );
}
