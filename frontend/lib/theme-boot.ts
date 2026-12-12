// Plain module (no "use client"): imported by the server layout and the client store.
export const THEME_KEY = "tracelab.theme";

/**
 * Runs before first paint (inlined in <head>), so a saved light theme never
 * flashes dark. Dark is the default per the spec.
 */
export const THEME_BOOT_SCRIPT = `try{if(localStorage.getItem("${THEME_KEY}")==="light")document.documentElement.classList.remove("dark")}catch(e){}`;
