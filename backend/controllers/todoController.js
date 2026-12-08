const Todo = require('../models/Todo');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../utils/apiResponse');

const listTodos = asyncHandler(async (req, res) => {
  const filter = {
    libraryId: req.user.libraryId,
    studentId: req.user._id,
  };

  if (req.query.completed === 'true') filter.completed = true;
  if (req.query.completed === 'false') filter.completed = false;

  const [tasks, allTasks] = await Promise.all([
    Todo.find(filter).sort({ completed: 1, dueDate: 1, createdAt: -1 }),
    Todo.find({ libraryId: req.user.libraryId, studentId: req.user._id }).select('completed'),
  ]);

  const totalTasks = allTasks.length;
  const completedTasks = allTasks.filter((t) => t.completed).length;
  const pendingTasks = totalTasks - completedTasks;
  const completionPercentage = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return sendSuccess(res, {
    message: 'Tasks fetched.',
    data: {
      tasks,
      summary: {
        totalTasks,
        completedTasks,
        pendingTasks,
        completionPercentage,
      },
    },
  });
});

const createTodo = asyncHandler(async (req, res) => {
  const { title, description, priority, dueDate } = req.body;

  const task = await Todo.create({
    libraryId: req.user.libraryId,
    studentId: req.user._id,
    title,
    description: description || '',
    priority: priority || 'medium',
    dueDate: dueDate ? new Date(dueDate) : null,
  });

  return sendCreated(res, { message: 'Task created.', data: task });
});

const updateTodo = asyncHandler(async (req, res) => {
  const task = await Todo.findOne({
    _id: req.params.id,
    libraryId: req.user.libraryId,
    studentId: req.user._id,
  });

  if (!task) {
    throw new AppError('Task not found.', 404, 'TODO_NOT_FOUND');
  }

  const { title, description, priority, dueDate, completed } = req.body;
  if (title !== undefined) task.title = title;
  if (description !== undefined) task.description = description;
  if (priority !== undefined) task.priority = priority;
  if (dueDate !== undefined) task.dueDate = dueDate ? new Date(dueDate) : null;
  if (completed !== undefined) {
    task.completed = Boolean(completed);
    task.completedAt = task.completed ? new Date() : null;
  }

  await task.save();
  return sendSuccess(res, { message: 'Task updated.', data: task });
});

const deleteTodo = asyncHandler(async (req, res) => {
  const deleted = await Todo.findOneAndDelete({
    _id: req.params.id,
    libraryId: req.user.libraryId,
    studentId: req.user._id,
  });

  if (!deleted) {
    throw new AppError('Task not found.', 404, 'TODO_NOT_FOUND');
  }

  return sendSuccess(res, { message: 'Task deleted.' });
});

module.exports = {
  listTodos,
  createTodo,
  updateTodo,
  deleteTodo,
};

