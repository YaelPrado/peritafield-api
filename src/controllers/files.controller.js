const files = require('../services/files.service');

exports.download = async (req, res) => {
  const { absolute, mimeType } = await files.locate(req.user, req.params.id);
  res.sendFile(absolute, {
    headers: { 'Content-Type': mimeType, 'Cache-Control': 'private, max-age=86400, immutable' },
    acceptRanges: true,
  });
};
