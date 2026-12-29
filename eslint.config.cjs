const globals = require('globals');
const pluginJs = require('@eslint/js');
const tseslint = require('typescript-eslint');
const pluginReact = require('eslint-plugin-react');
const pluginReactHooks = require('eslint-plugin-react-hooks');
const configPrettier = require('eslint-config-prettier');

module.exports = [
    {
        files: ["**/*.{js,mjs,cjs,ts,jsx,tsx}"],
        // Ignore pattern for dist/build files handled by global ignores usually, but can be explicit here or in a separate object
    },
    {
        ignores: ["dist/**", "test-results/**", "playwright-report/**", "dist-electron/**", "node_modules/**", "coverage/**", "temp_uploads/**", "server/**", "License Generator/**", "scripts/**", "tests/setup_load.js", "*.js", "electron/**", "eslint.config.cjs", "*.cjs"]
    },
    { languageOptions: { globals: globals.browser } },
    pluginJs.configs.recommended,
    ...tseslint.configs.recommended,
    {
        ...pluginReact.configs.flat.recommended,
        settings: {
            react: {
                version: 'detect'
            }
        }
    },
    {
        plugins: {
            'react-hooks': pluginReactHooks,
        },
        rules: {
            ...pluginReactHooks.configs.recommended.rules,
            "react/react-in-jsx-scope": "off",
            "react/prop-types": "off", // Not needed with TypeScript
            "@typescript-eslint/no-explicit-any": "warn",
            "@typescript-eslint/ban-ts-comment": "warn",
            "@typescript-eslint/no-unused-vars": "warn",
            "no-case-declarations": "off", // Common in old code
            "prefer-const": "warn",
            "no-empty": "warn",
            "no-empty-pattern": "warn",
            "react/no-unescaped-entities": "off",
            // Regras novas do React Compiler, que o projeto não usa: orientam, mas não bloqueiam o CI.
            "react-hooks/set-state-in-effect": "warn",
            "react-hooks/immutability": "warn",
            "react-hooks/purity": "warn",
            "react-hooks/refs": "warn",
            "no-use-before-define": "off",
            "@typescript-eslint/no-use-before-define": "off"
        }
    },
    configPrettier
];
