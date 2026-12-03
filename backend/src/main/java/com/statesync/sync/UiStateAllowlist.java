package com.statesync.sync;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.statesync.domain.enums.RejectCode;
import com.statesync.util.CanonicalJson;

import java.util.Iterator;
import java.util.Map;
import java.util.Set;

public final class UiStateAllowlist {
    public static final Set<String> TABS = Set.of("details", "statement", "review");
    public static final Set<String> FILTER_STATUS = Set.of("open", "all", "archived");

    private UiStateAllowlist() {}

    public static PatchValidator.Failure validate(ObjectNode uiPatch) {
        Iterator<Map.Entry<String, JsonNode>> it = uiPatch.fields();
        while (it.hasNext()) {
            Map.Entry<String, JsonNode> e = it.next();
            String key = e.getKey();
            JsonNode val = e.getValue();
            if ("fields".equals(key) || key.startsWith("fields.")) {
                return new PatchValidator.Failure(RejectCode.UNKNOWN_UI_KEY, "UI op cannot carry fields");
            }
            switch (key) {
                case "activeStep" -> {
                    if (!val.isInt() && !val.isIntegralNumber()) {
                        return new PatchValidator.Failure(RejectCode.UNKNOWN_UI_KEY, "activeStep must be int");
                    }
                    int step = val.asInt();
                    if (step < 0 || step > 4) {
                        return new PatchValidator.Failure(RejectCode.UNKNOWN_UI_KEY, "activeStep out of range");
                    }
                }
                case "activeTab" -> {
                    if (!val.isTextual() || !TABS.contains(val.asText())) {
                        return new PatchValidator.Failure(RejectCode.UNKNOWN_UI_KEY, "unknown activeTab");
                    }
                }
                case "filters" -> {
                    if (!val.isObject()) {
                        return new PatchValidator.Failure(RejectCode.UNKNOWN_UI_KEY, "filters must be object");
                    }
                    Iterator<Map.Entry<String, JsonNode>> fit = val.fields();
                    while (fit.hasNext()) {
                        Map.Entry<String, JsonNode> fe = fit.next();
                        if (!"status".equals(fe.getKey()) || !fe.getValue().isTextual()
                                || !FILTER_STATUS.contains(fe.getValue().asText())) {
                            return new PatchValidator.Failure(RejectCode.UNKNOWN_UI_KEY, "unknown filters key");
                        }
                    }
                }
                default -> {
                    return new PatchValidator.Failure(RejectCode.UNKNOWN_UI_KEY, "unknown UI key: " + key);
                }
            }
        }
        return null;
    }

    public static ObjectNode merge(ObjectNode current, ObjectNode patch) {
        ObjectNode next = current.deepCopy();
        Iterator<Map.Entry<String, JsonNode>> it = patch.fields();
        while (it.hasNext()) {
            Map.Entry<String, JsonNode> e = it.next();
            if ("filters".equals(e.getKey()) && e.getValue().isObject() && next.has("filters")) {
                ObjectNode filters = (ObjectNode) next.with("filters");
                e.getValue().fields().forEachRemaining(fe -> filters.set(fe.getKey(), fe.getValue()));
            } else {
                next.set(e.getKey(), e.getValue());
            }
        }
        return next;
    }

    public static ObjectNode parse(String json) {
        try {
            return (ObjectNode) CanonicalJson.mapper().readTree(json);
        } catch (Exception e) {
            return DocumentState.emptyUi();
        }
    }
}
