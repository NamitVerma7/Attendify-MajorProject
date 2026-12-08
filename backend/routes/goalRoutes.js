const express = require('express');
const goalController = require('../controllers/goalController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const { createGoalValidation, updateGoalValidation } = require('../validators/phase5Validator');

const router = express.Router();

router.use(authenticate, requireRoles(ROLES.STUDENT));

router.get('/', goalController.listGoals);
router.post('/', createGoalValidation, validateRequest, goalController.createGoal);
router.patch('/:id', updateGoalValidation, validateRequest, goalController.updateGoal);
router.delete('/:id', goalController.deleteGoal);

module.exports = router;

