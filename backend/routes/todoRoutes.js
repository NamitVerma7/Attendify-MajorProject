const express = require('express');
const todoController = require('../controllers/todoController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const { createTodoValidation, updateTodoValidation } = require('../validators/phase5Validator');

const router = express.Router();

router.use(authenticate, requireRoles(ROLES.STUDENT));

router.get('/', todoController.listTodos);
router.post('/', createTodoValidation, validateRequest, todoController.createTodo);
router.patch('/:id', updateTodoValidation, validateRequest, todoController.updateTodo);
router.delete('/:id', todoController.deleteTodo);

module.exports = router;

