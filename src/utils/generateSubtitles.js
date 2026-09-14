/**
 * generateSubtitles.js
 * Generates styled subtitle tracks from transcribed speech segments by cloning a template text track.
 */

export function generateSubtitleTracks(segments, templateTrack, audioClipStart = 0, maxTracksCap = 200, captionGroupId = null) {
    if (!templateTrack || !segments || segments.length === 0) return [];

    console.log(`[CaptionGenerator] Cloning template track "${templateTrack.name}" for ${segments.length} segments (Audio offset: ${audioClipStart}s)...`);

    const templateClip = templateTrack.clips?.[0];
    const templateClipStart = templateClip?.start || 0;

    const cappedSegments = segments.slice(0, maxTracksCap);
    if (segments.length > maxTracksCap) {
        console.warn(`[CaptionGenerator] Segment count (${segments.length}) exceeds safety cap of ${maxTracksCap}. Capping at ${maxTracksCap} tracks.`);
    }

    const resolvedGroupId = captionGroupId || ('cap_grp_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7));

    const generatedTracks = cappedSegments.map((segment, idx) => {
        const newTrack = JSON.parse(JSON.stringify(templateTrack));
        const newTrackId = 't_sub_' + Date.now() + '_' + idx + '_' + Math.random().toString(36).substring(2, 6);
        const newClipId = 'c_sub_' + Date.now() + '_' + idx + '_' + Math.random().toString(36).substring(2, 6);

        newTrack.id = newTrackId;
        newTrack.captionGroupId = resolvedGroupId;
        newTrack.isCaption = true;
        newTrack.captionSegmentIndex = idx;
        newTrack.captionMeta = {
            animationPresetId: null,
            sourceText: segment.text
        };

        const truncatedText = segment.text.length > 25 ? segment.text.substring(0, 25) + '...' : segment.text;
        newTrack.name = `Sub: ${truncatedText}`;

        if (newTrack.textOptions) {
            newTrack.textOptions.text = segment.text;
        } else {
            newTrack.textOptions = { text: segment.text };
        }
        if (newTrack.text !== undefined) {
            newTrack.text = segment.text;
        }

        const absoluteSegmentStart = audioClipStart + segment.start;
        const duration = Math.max(0.1, segment.end - segment.start);

        if (!newTrack.clips || newTrack.clips.length === 0) {
            newTrack.clips = [{ id: newClipId, start: absoluteSegmentStart, duration }];
        } else {
            newTrack.clips[0].id = newClipId;
            newTrack.clips[0].start = absoluteSegmentStart;
            newTrack.clips[0].duration = duration;
        }

        const timeShift = absoluteSegmentStart - templateClipStart;
        shiftTrackKeyframes(newTrack, timeShift);

        return newTrack;
    });

    console.log(`[CaptionGenerator] Successfully generated ${generatedTracks.length} styled subtitle tracks.`);
    return generatedTracks;
}

/**
 * Shifts all keyframes in a track's transform and textOptions by timeShift seconds
 */
export function shiftTrackKeyframes(track, timeShift) {
    if (!track) return;

    const shiftPropertyKeyframes = (container) => {
        if (!container || typeof container !== 'object') return;
        Object.keys(container).forEach(propKey => {
            const prop = container[propKey];
            if (prop && Array.isArray(prop.keyframes)) {
                prop.keyframes.forEach(kf => {
                    kf.time = Math.max(0, kf.time + timeShift);
                });
                // Keep keyframes sorted by time
                prop.keyframes.sort((a, b) => a.time - b.time);
            }
        });
    };

    shiftPropertyKeyframes(track.transform);
    shiftPropertyKeyframes(track.textOptions);
}
