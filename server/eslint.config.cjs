const globals = require('globals');
const pluginJs = require('@eslint/js');
const configPrettier = require('eslint-config-prettier');

module.exports = [
    { files: ['**/*.js', '**/*.mjs', '**/*.cjs'] },
    {
        languageOptions: {
            globals: {
                ...globals.node,
                ...globals.es2021
            },
            sourceType: 'commonjs'
        }
    },
    pluginJs.configs.recommended,
    {
        rules: {
            'no-unused-vars': ['warn', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }],
            'no-undef': 'warn'
        }
    },
    configPrettier
];
