export const copyToClipboard = async (text: string): Promise<boolean> => {
    // Tenta primeiro o clipboard API moderno (funciona em HTTPS ou localhost)
    if (navigator.clipboard) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (err) {
            console.warn('Clipboard API falhou, tentando fallback', err);
        }
    }

    // Fallback para HTTP simples usando document.execCommand (funciona na versão Web via IP)
    const textArea = document.createElement("textarea");
    textArea.value = text;
    // Ocultar textarea para não estragar layout
    textArea.style.top = "0";
    textArea.style.left = "0";
    textArea.style.position = "fixed";
    textArea.style.opacity = "0";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();

    try {
        const successful = document.execCommand('copy');
        document.body.removeChild(textArea);
        return successful;
    } catch (err) {
        console.error('Fallback ao copiar falhou', err);
        document.body.removeChild(textArea);
        return false;
    }
};
