import type { SystemParams } from '../types';

/** 系统参数出厂默认值（方案 3.3 节），用于参数面板的"已修改"提示与"恢复默认值"。运行值以后端为准。 */
export const DEFAULT_SYSTEM_PARAMS: SystemParams = {
  shadowThreshold: 30,
  mechanismDevThreshold: 8,
  aiDevWarn: 10,
  calcTimeout: 5,
  allowAutoOnMechanism: false,
  stableLen: 20,
  stableTol: 0.05,
};

export const ROLE_LABEL: Record<string, string> = {
  operator: '操作工',
  engineer: '工程师',
  process_lead: '工艺负责人',
  model_admin: '模型管理员',
};
