/* Limits the engine enforces too (see config/model.rs). Kept here so the UI can warn before sending. */

export const MAX_CUSTOM_STATUSES = 3;
/** Discord's limit for `details` and `state`. */
export const MAX_TEMPLATE_CHARS = 128;
export const MAX_BUTTONS = 2;
/** Discord's limit for a button label. */
export const MAX_BUTTON_LABEL_CHARS = 31;
/** The eight status presets of the original app. */
export const PRESETS = ["Creating", "Mixing", "Mastering", "Sound Design", "Arranging", "Composing", "Producing", "Editing"];
