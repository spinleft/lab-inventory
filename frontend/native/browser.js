// Native Shell uses its own storage namespace. Import the prior browser
// preferences once so an upgrade keeps the operator's server and lab.
export function createHost() {
  return {
    call(name) {
      if (name !== "inventory.config") throw new Error("Unknown host call");
      const preferences = {};
      for (const key of ["apiBaseUrl", "selectedLaboratoryId", "selectedLaboratoryScope", "theme"]) {
        preferences[key] = localStorage.getItem("labInventory." + key);
      }
      return { preferences, apiBaseUrl: window.__LAB_INVENTORY_CONFIG__?.apiBaseUrl, origin: location.origin };
    },
  };
}
