const openRouter = require('./openrouter');

module.exports = { transcribe: (buffer, apiKey, track) => openRouter.transcribe(buffer, apiKey, 'ogg', track) };
