import mongoose from 'mongoose';

const learnedRuleSchema = new mongoose.Schema(
  {
    ruleKey: {
      type: String,
      index: true,
      sparse: true,
    },
    category: {
      type: String,
      enum: [
        'LATEX_SYNTAX',
        'PARSING_EXTRACTION',
        'FORMATTING_STYLE',
        'PAGE_LAYOUT',
        'SECURITY_BLOCK',
        'GENERAL',
      ],
      required: true,
      default: 'GENERAL',
    },
    userFeedback: {
      type: String,
      required: true,
      trim: true,
    },
    problemIdentified: {
      type: String,
      required: true,
      trim: true,
    },
    ruleInstruction: {
      type: String,
      required: true,
      trim: true,
    },
    exampleBefore: {
      type: String,
      default: '',
    },
    exampleAfter: {
      type: String,
      default: '',
    },
    confidenceScore: {
      type: Number,
      default: 0.85,
      min: 0,
      max: 1,
    },
    status: {
      type: String,
      enum: ['active', 'pending_review', 'rejected', 'disabled'],
      default: 'pending_review',
      index: true,
    },
    flaggedAsInjection: {
      type: Boolean,
      default: false,
      index: true,
    },
    rejectionReason: {
      type: String,
      default: '',
    },
    usageCount: {
      type: Number,
      default: 0,
    },
    createdByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for fast retrieval in prompt injection
learnedRuleSchema.index({ status: 1, category: 1 });
learnedRuleSchema.index({ createdAt: -1 });

const LearnedRule = mongoose.model('LearnedRule', learnedRuleSchema);

export default LearnedRule;
