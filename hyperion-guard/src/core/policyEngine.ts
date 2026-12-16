import { PolicyContext, PolicyDecision, RiskAssessment } from './types';

export class PolicyEngine {
  public evaluate(assessment: RiskAssessment, context: PolicyContext): PolicyDecision {
    const score = context.strictMode
      ? Math.min(100, assessment.riskScore + 10)
      : assessment.riskScore;

    if (context.isProtectedActor) {
      return {
        action: score >= 85 ? 'LOG_ONLY' : 'NONE',
        triggerLockdown: false,
        reason: 'Actor protegido en lista de confianza o propietario del servidor',
      };
    }

    const isCriticalInfra =
      assessment.category === 'ANTI_NUKE' || assessment.category === 'PERMISSIONS';

    if (score >= 90 && isCriticalInfra) {
      return {
        action: 'BAN',
        triggerLockdown: true,
        reason: `Riesgo crítico (${score}/100) en ${assessment.category}`,
      };
    }

    if (score >= 80 && isCriticalInfra) {
      return {
        action: 'STRIP_ROLES',
        triggerLockdown: score >= 88,
        reason: `Contención de privilegios por alto riesgo (${score}/100) en ${assessment.category}`,
      };
    }

    if (assessment.category === 'ANTI_RAID' && score >= 75) {
      return {
        action: 'KICK',
        triggerLockdown: score >= 85,
        reason: `Mitigación de raid (${score}/100)`,
      };
    }

    if (score >= 85) {
      return {
        action: 'QUARANTINE',
        triggerLockdown: false,
        reason: `Cuarentena automática por riesgo elevado (${score}/100)`,
      };
    }

    if (score >= 60) {
      return {
        action: 'TIMEOUT',
        durationMs: 15 * 60 * 1000,
        triggerLockdown: false,
        reason: `Aislamiento temporal de 15m por riesgo (${score}/100)`,
      };
    }

    if (score >= 35) {
      return {
        action: 'LOG_ONLY',
        triggerLockdown: false,
        reason: `Actividad monitoreada (${score}/100)`,
      };
    }

    return {
      action: 'NONE',
      triggerLockdown: false,
      reason: 'Por debajo del umbral de acción',
    };
  }
}