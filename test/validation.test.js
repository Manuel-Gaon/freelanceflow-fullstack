import test from "node:test";
import assert from "node:assert/strict";

import {
    isPastDate,
    isValidDate,
    parseStack,
    todayISO,
    validateProjectInput,
    validateVersion,
    ValidationError,
} from "../src/validation.js";

test("acepta un proyecto válido y aplica valores por defecto", () => {
    const result = validateProjectInput({
        name: "  FreelanceFlow  ",
        summary: "  Gestión de proyectos  ",
        stack: "HTML, CSS, JavaScript, HTML",
    });

    assert.deepEqual(result, {
        name: "FreelanceFlow",
        client: "",
        summary: "Gestión de proyectos",
        dueDate: "",
        status: "pendiente",
        priority: "media",
        stack: ["HTML", "CSS", "JavaScript"],
    });
});

test("rechaza campos obligatorios, longitudes, estados, prioridades y fechas", () => {
    assert.throws(() => validateProjectInput({}), (error) => {
        assert.ok(error instanceof ValidationError);
        assert.ok(error.details.name);
        assert.ok(error.details.summary);
        return true;
    });

    for (const dueDate of ["2024-02-30", "2024-13-01", "2024-1-01", "nope", "2024-01-01T00:00:00Z"]) {
        assert.throws(() => validateProjectInput({ name: "X", summary: "Y", dueDate }), ValidationError);
    }
    assert.ok(isValidDate("2024-02-29"));
    assert.ok(!isValidDate("2023-02-29"));

    assert.throws(() => validateProjectInput({ name: "X", summary: "Y", status: "otro" }), ValidationError);
    assert.throws(() => validateProjectInput({ name: "X", summary: "Y", priority: "urgente" }), ValidationError);
    assert.throws(() => validateProjectInput({ name: "a".repeat(101), summary: "Y" }), ValidationError);
    assert.throws(() => validateProjectInput({ name: "X", summary: "a".repeat(601) }), ValidationError);
    assert.throws(() => validateProjectInput({ name: "X", summary: "Y", client: "a".repeat(101) }), ValidationError);
    assert.throws(() => validateProjectInput({ name: "X", summary: "Y", stack: "a".repeat(301) }), ValidationError);
});

test("rechaza fechas límite pasadas pero permite hoy y futuro", () => {
    const today = todayISO();
    const tomorrowDate = new Date();
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const tomorrow = todayISO(tomorrowDate);

    for (const dueDate of ["2000-01-01", "2020-12-31", "2024-02-29"]) {
        assert.ok(isPastDate(dueDate, today));
        assert.throws(
            () => validateProjectInput({ name: "X", summary: "Y", dueDate }),
            (error) => error instanceof ValidationError && Boolean(error.details.dueDate)
        );
    }

    assert.doesNotThrow(() => validateProjectInput({ name: "X", summary: "Y", dueDate: today }));
    assert.doesNotThrow(() => validateProjectInput({ name: "X", summary: "Y", dueDate: tomorrow }));
    assert.doesNotThrow(() => validateProjectInput({ name: "X", summary: "Y", dueDate: "" }));
});

test("valida listas de tecnologías sin romper contenido que parezca HTML", () => {
    assert.deepEqual(parseStack([" HTML ", "", "CSS", "HTML"]), ["HTML", "CSS"]);
    assert.deepEqual(parseStack("React, Vue, React"), ["React", "Vue"]);
    assert.throws(() => parseStack(["HTML", 1]), ValidationError);

    const payload = "<img src=x onerror=alert(1)><script>alert(1)</script>";
    const result = validateProjectInput({ name: payload, summary: payload, stack: [payload] });
    assert.equal(result.name, payload);
    assert.equal(result.summary, payload.slice(0, 600));
    assert.deepEqual(result.stack, [payload]);
});

test("PATCH permite campos parciales y permite vaciar cliente, fecha y stack", () => {
    assert.deepEqual(validateProjectInput({}, { partial: true }), {});
    assert.deepEqual(validateProjectInput({ client: "", dueDate: "", stack: [] }, { partial: true }), {
        client: "", dueDate: "", stack: [],
    });
    assert.deepEqual(validateProjectInput({ name: " Nuevo " }, { partial: true }), { name: "Nuevo" });
    assert.throws(() => validateProjectInput({ name: "" }, { partial: true }), ValidationError);
    assert.throws(() => validateProjectInput({ summary: "" }, { partial: true }), ValidationError);
});

test("valida versión optimistic locking", () => {
    assert.equal(validateVersion(undefined), undefined);
    assert.equal(validateVersion(1), 1);
    assert.throws(() => validateVersion(0), ValidationError);
    assert.throws(() => validateVersion(1.5), ValidationError);
    assert.throws(() => validateVersion("1"), ValidationError);
});
