import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";

export default [
  {
    ignores: ["dist/**", "node_modules/**", "release/**", "release-*/**"]
  },
  js.configs.recommended,
  {
    files: ["vite.config.js", "postcss.config.js", "tailwind.config.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        process: "readonly",
        URL: "readonly",
        fetch: "readonly",
        Buffer: "readonly",
        console: "readonly",
        __dirname: "readonly"
      }
    }
  },
  {
    files: ["electron/**/*.{js,cjs}", "server/**/*.js", "api/**/*.{js,mjs}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        process: "readonly",
        URL: "readonly",
        Response: "readonly",
        Buffer: "readonly",
        console: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        structuredClone: "readonly",
        AbortController: "readonly"
      }
    }
  },
  {
    files: ["electron/**/*.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      globals: {
        require: "readonly"
      }
    }
  },
  {
    files: ["src/**/*.{js,jsx}"],
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "no-unused-vars": "warn",
      "no-undef": "error",
      "no-empty": ["warn", { "allowEmptyCatch": true }]
    },
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parserOptions: {
        ecmaFeatures: {
          jsx: true
        }
      },
      globals: {
        __APP_VERSION__: "readonly",
        URLSearchParams: "readonly",
        document: "readonly",
        window: "readonly",
        navigator: "readonly",
        console: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        requestAnimationFrame: "readonly",
        cancelAnimationFrame: "readonly",
        requestIdleCallback: "readonly",
        cancelIdleCallback: "readonly",
        performance: "readonly",
        localStorage: "readonly",
        sessionStorage: "readonly",
        OfflineAudioContext: "readonly",
        AudioContext: "readonly",
        webkitAudioContext: "readonly",
        MediaRecorder: "readonly",
        ResizeObserver: "readonly",
        caches: "readonly",
        prompt: "readonly",
        Path2D: "readonly",
        OffscreenCanvas: "readonly",
        Uint8ClampedArray: "readonly",
        Uint8Array: "readonly",
        Int32Array: "readonly",
        Float32Array: "readonly",
        Math: "readonly",
        URL: "readonly",
        Blob: "readonly",
        File: "readonly",
        FileReader: "readonly",
        Image: "readonly",
        Audio: "readonly",
        fetch: "readonly",
        Date: "readonly",
        Promise: "readonly",
        Event: "readonly",
        MouseEvent: "readonly",
        KeyboardEvent: "readonly",
        CustomEvent: "readonly",
        parseInt: "readonly",
        parseFloat: "readonly",
        isNaN: "readonly",
        FormData: "readonly",
        Map: "readonly",
        Set: "readonly",
        Array: "readonly",
        Object: "readonly",
        String: "readonly",
        Number: "readonly",
        Boolean: "readonly",
        alert: "readonly",
        btoa: "readonly",
        atob: "readonly",
        structuredClone: "readonly",
        crypto: "readonly"
      }
    }
  }
];
