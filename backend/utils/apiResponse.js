const sendSuccess = (res, { statusCode = 200, message = 'Success', data = null, meta = null } = {}) => {
  const payload = {
    success: true,
    message,
    data,
  };
  if (meta) payload.meta = meta;
  return res.status(statusCode).json(payload);
};

const sendCreated = (res, { message = 'Created successfully', data = null, meta = null } = {}) => {
  return sendSuccess(res, { statusCode: 201, message, data, meta });
};

const sendPaginated = (res, { message = 'Success', data = [], page = 1, limit = 20, total = 0 } = {}) => {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return sendSuccess(res, {
    statusCode: 200,
    message,
    data,
    meta: {
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    },
  });
};

module.exports = {
  sendSuccess,
  sendCreated,
  sendPaginated,
};

