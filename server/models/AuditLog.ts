import mongoose, { Schema, Document } from 'mongoose';

export interface IAuditLogDocument extends Document {
  id: string;
  adminId?: string;
  adminEmail: string;
  action: string;
  targetUserId?: string;
  targetUserEmail?: string;
  details: string;
  status: 'SUCCESS' | 'FAILED';
  ip?: string;
  timestamp: string;
  metadata?: Record<string, any>;
  createdAt?: Date;
}

const AuditLogSchema: Schema = new Schema(
  {
    id: { type: String, required: true, index: true },
    adminId: { type: String, index: true },
    adminEmail: { type: String, required: true, index: true },
    action: { type: String, required: true, index: true },
    targetUserId: { type: String, index: true },
    targetUserEmail: { type: String, index: true },
    details: { type: String, required: true },
    status: { type: String, enum: ['SUCCESS', 'FAILED'], default: 'SUCCESS', index: true },
    ip: { type: String },
    timestamp: { type: String, required: true },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  {
    timestamps: true,
    strict: false,
  }
);

AuditLogSchema.index({ createdAt: -1 });

export const AuditLogModel: mongoose.Model<IAuditLogDocument> =
  (mongoose.models.AuditLog as mongoose.Model<IAuditLogDocument>) ||
  mongoose.model<IAuditLogDocument>('AuditLog', AuditLogSchema);
