const openRouter = require('./openrouter');

module.exports = { transcribe: (buffer, apiKey) => openRouter.transcribe(buffer, apiKey, 'ogg') };
