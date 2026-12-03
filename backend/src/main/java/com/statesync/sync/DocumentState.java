package com.statesync.sync;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.statesync.util.CanonicalJson;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

public final class DocumentState {
    public static final int SCHEMA_VERSION = 1;

    private DocumentState() {}

    public static ObjectNode empty() {
        ObjectNode root = CanonicalJson.mapper().createObjectNode();
        root.put("schemaVersion", SCHEMA_VERSION);
        root.set("fields", CanonicalJson.mapper().createObjectNode());
        return root;
    }

    public static ObjectNode emptyUi() {
        ObjectNode ui = CanonicalJson.mapper().createObjectNode();
        ui.put("activeStep", 0);
        ui.put("activeTab", "details");
        ObjectNode filters = CanonicalJson.mapper().createObjectNode();
        filters.put("status", "open");
        ui.set("filters", filters);
        return ui;
    }

    public static ObjectNode parse(String json) {
        try {
            return (ObjectNode) CanonicalJson.mapper().readTree(json);
        } catch (Exception e) {
            throw new IllegalArgumentException("invalid document state", e);
        }
    }

    public static Map<String, JsonNode> fieldsMap(ObjectNode state) {
        ObjectNode fields = (ObjectNode) state.with("fields");
        Map<String, JsonNode> map = new LinkedHashMap<>();
        Iterator<Map.Entry<String, JsonNode>> it = fields.fields();
        while (it.hasNext()) {
            Map.Entry<String, JsonNode> e = it.next();
            map.put(e.getKey(), e.getValue());
        }
        return map;
    }

    public static ObjectNode applyPatch(ObjectNode state, Map<String, JsonNode> set, Iterable<String> unset) {
        ObjectNode copy = state.deepCopy();
        ObjectNode fields = (ObjectNode) copy.with("fields");
        if (set != null) {
            set.forEach(fields::set);
        }
        if (unset != null) {
            unset.forEach(fields::remove);
        }
        copy.put("schemaVersion", SCHEMA_VERSION);
        return copy;
    }
}
