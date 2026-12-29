/** @type {import('tailwindcss').Config} */
export default {
    content: [
        './index.html',
        './src/**/*.{js,ts,jsx,tsx}',
        './*.{js,ts,jsx,tsx}' // Include root files like App.tsx if they remain there (though we moved them)
    ],
    darkMode: 'class',
    theme: {
        extend: {
            colors: {
                // Light Theme
                primary: '#16A34A', // Green 600
                'primary-light': '#22C55E', // Green 500
                secondary: '#F8FAFC', // Slate 50
                income: '#059669', // Emerald 600
                expense: '#DC2626', // Red 600
                warning: '#D97706', // Amber 600
                'text-color': '#0F172A', // Slate 900
                'text-secondary': '#475569', // Slate 600
                'card-bg': '#FFFFFF',
                'border-color': '#E2E8F0', // Slate 200
                'goal-color': '#15803d', // Green 700
                'goal-light': '#86efac', // Green 300

                // Dark Theme - NEON GESTÃO LEVEL
                'dark-primary': '#22C55E', // Neon Green (Green 500)
                'dark-primary-light': '#4ADE80', // Green 400
                'dark-secondary': '#020617', // Rich Black
                'dark-income': '#34D399', // Emerald 400
                'dark-expense': '#F87171', // Red 400
                'dark-warning': '#FBBF24', // Amber 400
                'dark-text-color': '#F8FAFC', // Slate 50
                'dark-text-secondary': '#94A3B8', // Slate 400
                'dark-card-bg': '#0F172A', // Slate 900 (Darker)
                'dark-border-color': '#1E293B', // Slate 800
                'dark-goal-color': '#22C55E',
                'dark-goal-light': '#4ADE80'
            },
            fontFamily: {
                roboto: ['Roboto', 'sans-serif'],
                poppins: ['Poppins', 'sans-serif'],
                'bebas-neue': ['"Bebas Neue"', 'cursive']
            },
            fontSize: {
                xs: '.75rem',
                sm: '.875rem',
                base: '1rem',
                lg: '1.125rem',
                xl: '1.25rem',
                '2xl': '1.5rem',
                '3xl': '1.875rem',
                '4xl': '2.25rem',
                '5xl': '3rem'
            },
            animation: {
                pulse_custom: 'pulse_custom 2s cubic-bezier(0.4, 0, 0.6, 1) infinite'
            },
            keyframes: {
                pulse_custom: {
                    '0%, 100%': { opacity: '1' },
                    '50%': { opacity: '.7' }
                }
            }
        }
    },
    plugins: []
};
