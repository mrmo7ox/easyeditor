export const API_GUIDE = `EasyEditor agent API

MODEL
- A project holds assets. Assets are media (video, image, audio) or compositions.
- A composition is a timeline: width, height, fps, duration (seconds), background color, and a stack of layers.
- Layers are listed top to bottom: index 0 is drawn on top.
- Each layer has one clip with start (when it appears, in composition seconds) and duration. Media layers also have sourceOffset (seconds skipped at the start of the source).
- Coordinates are composition pixels with (0,0) at the top-left. A layer's position is where its anchor point sits; the default is the composition center [width/2, height/2].
- Shape paths and masks use layer-local pixels: (0,0) is the layer center, so a rect at x:0,y:0 is centered on the layer.
- anchorPoint [x,y] is the point the layer rotates and scales around, in layer-local pixels. It defaults to [0,0] (the layer center), so position is the layer center until you move it. set_anchor_point moves it to a preset (top-left, top, top-right, left, center, right, bottom-left, bottom, bottom-right) or an exact point and shifts position so the layer stays put; set_property on anchorPoint moves the layer instead.

PROPERTIES AND ANIMATION
- reset_layer puts a layer's transform and/or effect controls back to their original values (keyframes on those properties are removed).
- copy_layers copies one or many layers into the same or another composition (like copy and paste in the editor). The copies keep names, timing, keyframes, effects and masks; parenting and particle sources between copied layers point to the new copies. A precomp layer cannot be pasted into a composition it already contains.
- Animatable properties live on each layer: anchorPoint [x,y], position [x,y], scale [x%,y%], rotation (deg), opacity (0-100), volume, speed, text properties (fontSize, tracking, ...), effect parameters (effect_<instanceId>_<controlId>) and mask parameters (mask_<maskId>_x|y|width|height|expansion, plus mask_<maskId>_roundness for rounded corners on rect masks).
- set_property sets a static value. set_keyframes animates: keyframe times are absolute composition seconds; easing applies from that keyframe to the next (linear, hold, ease-in, ease-out, ease-in-out, bezier, bounce, elastic).
- apply_animation_preset is the fastest way to get polished motion (fade-in, slide-in-left, pop-in, ken-burns, ...). Presets write normal keyframes you can edit later.
- 3D: set threeD: true on a layer (add_* or update_layer) to unlock positionZ, rotationX and rotationY with real perspective. Positive positionZ moves away from the viewer. A camera layer's fov sets the lens (default about 40 degrees). The camera affects layers below it: position, rotation and zoom pan, roll and zoom every layer, while its positionZ (positive dollies in), rotationX (tilt) and rotationY (pan) only move 3D layers, which also get parallax from the camera position. Set the camera's depthOfField to 1 for a focus point: 3D layers and useCamera particles blur the further they are from focusDistance (pixels from the camera; default is the comp plane), with aperture setting the blur strength; keyframe focusDistance to pull focus. Put many layers in a precomp and make the precomp layer 3D to tilt them together (for example a wall of video tiles).
- Turn on motionBlur (update_layer) for fast moves; it also blurs particles and shakes.

EFFECTS
- list_effects shows video and audio effects with their control ids. Audio effects on a precomp layer apply to all the audio inside it. add_effect returns an instanceId; update_effect changes parameters (static or keyframed). copy_effects copies some or all effects of a layer (settings and keyframes included) onto other layers in any composition; effects that do not fit a layer type are skipped.
- list_text_animations shows per-character text animations; add them to text layers with add_effect.
- An adjustment layer applies its effects to every layer below it.
- Generators: "particles" (drift, burst or rain of dots, squares or streaks, with 3D tumble and depth; shape "file" uses the layer's own content as each particle, or set sources to a comma-separated list of other layer ids (they can be hidden) to scatter copies of those layers. positionX/Y/Z move the whole particle field and fieldDepth spreads it in real 3D depth with perspective; keyframe positionZ with loopDepth on for an endless fly-through, and rotationX/rotationY to orbit the field. Turn on useCamera and put the particle layer below a camera layer to move inside the particles with the camera instead: animate the camera's position, positionZ, rotationX/Y and zoom; with loopDepth the field wraps around the camera so it never runs out) and "light-leak" (moving colored light; keyframe intensity for flashes). Put them on a solid sized to the composition, or light-leak on an adjustment layer to light everything below.
- Motion and distortion: "shake" (wiggle position/rotation/zoom), "turbulent-displace", "radial-blur" (zoom or spin), "directional-blur".
- 3D models: import_model reads a .obj file (plus its .mtl and textures from the same folder) and add_model_layer places it. The model is fitted into a 1080 px square layer box, so position/scale/opacity/masks/effects work as on any layer. Turn it with modelRotationX/Y/Z (keyframe them) or modelSpin (degrees per second), size it inside the box with modelZoom, light it with lightAzimuth, lightElevation, lightIntensity, ambientLight and reflection. update_layer model: { material: original | chrome | gold | metal | glossy | plastic | clay, color, wireframe, flatShading } changes the look. Add outer-glow or motion blur for the shiny 3D-object look used in edits.
- Text animations include "scramble-text" (random letters that decode) and "color-sweep" (letters change color one by one).
- Blend modes: source-over (normal), darken, multiply, color-burn, lighten, screen, color-dodge, lighter (add), overlay, soft-light, hard-light, difference, exclusion.

RECOMMENDED WORKFLOW
1. create_project (makes a 1920x1080 30fps 10s composition by default) or list_projects / get_project.
2. import_media (local files) or import_youtube (needs yt-dlp; only use content you have rights to), then add_media_layer, or add_text_layer / add_solid_layer / add_shape_layer.
3. Arrange timing with update_layer (start, duration), stack order with move_layer, parenting with update_layer parentId.
4. Animate with apply_animation_preset or set_keyframes; add effects with add_effect.
5. render_frame at a few key times and look at the images to verify layout and timing.
6. export_video to produce the final file.

NOTES
- Every call reads and writes the project on disk. If the EasyEditor app has the project open, it reloads automatically.
- Ids come back from create/add calls; use get_project to rediscover them.
- render_frame and export_video need the built editor (npm run build) and run a hidden EasyEditor window.
- import_psd turns a Photoshop file into an editable composition (groups become nested compositions, text stays editable, solid shapes stay vector, masks and clipping are baked into pixels). Read its summary.warnings and summary.fonts: missing fonts render with a fallback until installed.
- export_video accepts metadata: title, description, keywords, author, copyright, comment, creationDate and GPS (latitude/longitude/altitude) for SEO. With metadata.profile "phone" and format mp4 or mov, the file carries Apple QuickTime camera keys (make, model, software, creation date, location) like a video recorded on an iPhone; pick deviceId or use custom with make and model. Most social platforms strip file metadata on upload, so put the same title and description in the upload form too.`
