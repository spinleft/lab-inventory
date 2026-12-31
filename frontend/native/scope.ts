export type LocalLaboratoryScope = {
  kind: "local";
  laboratoryId: string;
};

export type RemoteLaboratoryScope = {
  kind: "remote";
  remoteLaboratoryId: string;
  remoteNodeId: string;
};

export type LaboratoryDataScope = LocalLaboratoryScope | RemoteLaboratoryScope;

export function localLaboratoryScope(laboratoryId: string): LocalLaboratoryScope {
  return { kind: "local", laboratoryId };
}

export function remoteLaboratoryScope(
  remoteNodeId: string,
  remoteLaboratoryId: string,
): RemoteLaboratoryScope {
  return { kind: "remote", remoteNodeId, remoteLaboratoryId };
}

export function laboratoryScopeId(scope: LaboratoryDataScope) {
  return scope.kind === "local" ? scope.laboratoryId : scope.remoteLaboratoryId;
}

export function laboratoryScopeKey(scope: LaboratoryDataScope) {
  if (scope.kind === "local") {
    return `local:${scope.laboratoryId}`;
  }
  return `remote:${scope.remoteNodeId}:${scope.remoteLaboratoryId}`;
}

export function parseLaboratoryScopeValue(value: string): LaboratoryDataScope | null {
  const parts = value.split(":");
  if (parts[0] === "local" && parts.length === 2 && parts[1]) {
    return localLaboratoryScope(parts[1]);
  }
  if (parts[0] === "remote" && parts.length === 3 && parts[1] && parts[2]) {
    return remoteLaboratoryScope(parts[1], parts[2]);
  }
  return null;
}

export function laboratoryCollectionPath(
  scope: LaboratoryDataScope,
  collection: string,
  systemAdmin = false,
) {
  if (scope.kind === "local") {
    const prefix = systemAdmin ? `/admin/laboratories/${scope.laboratoryId}` : "/local";
    return collection ? `${prefix}/${collection}` : prefix;
  }
  return `/federation/nodes/${scope.remoteNodeId}/laboratories/${scope.remoteLaboratoryId}/${collection}`;
}
