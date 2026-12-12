(() => {
    "use strict";

    const STATUS_LABELS = {
        pendiente: "Pendiente",
        "en-progreso": "En progreso",
        completado: "Completado",
    };
    const PRIORITY_LABELS = { baja: "Baja", media: "Media", alta: "Alta" };
    const SESSION_FIELDS = new Set(["name", "client", "summary", "dueDate", "status", "priority", "stack"]);

    const authView = document.getElementById("auth-view");
    const appView = document.getElementById("app-view");
    const loginForm = document.getElementById("login-form");
    const registerForm = document.getElementById("register-form");
    const showLoginButton = document.getElementById("show-login");
    const showRegisterButton = document.getElementById("show-register");
    const authMessage = document.getElementById("auth-message");
    const form = document.getElementById("project-form");
    const projectList = document.getElementById("project-list");
    const emptyState = document.getElementById("empty-state");
    const resultsCount = document.getElementById("results-count");
    const formMessage = document.getElementById("form-message");
    const storageMessage = document.getElementById("storage-message");
    const cancelEditButton = document.getElementById("cancel-edit");
    const submitButton = document.getElementById("submit-project");
    const formTitle = document.getElementById("form-title");
    const detailPanel = document.getElementById("project-detail");
    const detailContent = document.getElementById("project-detail-content");
    const detailTitle = document.getElementById("detail-title");
    const paginationElement = document.getElementById("pagination");
    const userEmail = document.getElementById("user-email");

    const fields = {
        name: document.getElementById("project-name"),
        client: document.getElementById("project-client"),
        summary: document.getElementById("project-summary"),
        dueDate: document.getElementById("project-due-date"),
        status: document.getElementById("project-status"),
        priority: document.getElementById("project-priority"),
        stack: document.getElementById("project-stack"),
    };

    const fieldErrors = {
        name: document.getElementById("name-error"),
        client: document.getElementById("client-error"),
        summary: document.getElementById("summary-error"),
        dueDate: document.getElementById("dueDate-error"),
        status: document.getElementById("status-error"),
        priority: document.getElementById("priority-error"),
        stack: document.getElementById("stack-error"),
    };

    const searchInput = document.getElementById("search-projects");
    const filterStatus = document.getElementById("filter-status");
    const filterPriority = document.getElementById("filter-priority");
    const sortProjects = document.getElementById("sort-projects");
    const orderProjects = document.getElementById("order-projects");
    const clearFiltersButton = document.getElementById("clear-filters");
    const importFile = document.getElementById("import-file");

    let editingId = null;
    let editingVersion = null;
    let selectedProjectId = null;
    let currentProjects = [];
    let pagination = { page: 1, totalPages: 1, total: 0 };
    let filters = { search: "", status: "", priority: "", sort: "createdAt", order: "desc", page: 1, limit: 12 };
    let searchTimer = null;
    let currentUser = null;

    const channel = typeof BroadcastChannel === "function"
        ? new BroadcastChannel("freelanceflow-fullstack")
        : null;

    function getCookie(name) {
        const prefix = `${name}=`;
        return document.cookie
            .split(";")
            .map((part) => part.trim())
            .find((part) => part.startsWith(prefix))
            ?.slice(prefix.length) || "";
    }

    function decodeCookie(value) {
        try { return decodeURIComponent(value); } catch { return value; }
    }

    async function api(url, options = {}) {
        const method = (options.method || "GET").toUpperCase();
        const headers = { ...(options.headers || {}) };
        const body = options.body;

        if (body && !(body instanceof FormData) && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
        if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
            const csrf = decodeCookie(getCookie("freelanceflow.csrf"));
            if (csrf) headers["X-CSRF-Token"] = csrf;
        }

        const response = await fetch(url, {
            ...options,
            method,
            headers,
            credentials: "same-origin",
            body,
        });

        let payload = null;
        if (response.status !== 204) {
            try { payload = await response.json(); } catch { payload = null; }
        }

        if (!response.ok) {
            const error = new Error(payload?.error?.message || `Error ${response.status}`);
            error.status = response.status;
            error.details = payload?.error?.details || {};
            error.current = payload?.current || null;
            throw error;
        }
        return payload;
    }

    function todayISO() {
        const date = new Date();
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
    }

    function scrollToElement(element) {
        if (!element) return;
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        element.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }

    function setText(id, value) {
        const element = document.getElementById(id);
        if (element) element.textContent = String(value);
    }

    function setFormMessage(message, type = "") {
        formMessage.textContent = message;
        if (type) formMessage.dataset.type = type; else delete formMessage.dataset.type;
    }

    function setStorageMessage(message, type = "warning") {
        storageMessage.textContent = message;
        if (message) storageMessage.dataset.type = type; else delete storageMessage.dataset.type;
    }

    function setAuthMessage(message, type = "") {
        authMessage.textContent = message;
        if (type) authMessage.dataset.type = type; else delete authMessage.dataset.type;
    }

    function clearAuthErrors(prefix) {
        for (const key of ["email", "password", "passwordConfirm"]) {
            const error = document.getElementById(`${prefix}-${key}-error`);
            const field = document.getElementById(`${prefix}-${key}`);
            if (error) error.textContent = "";
            if (field) field.removeAttribute("aria-invalid");
        }
    }

    function showAuthErrors(error, prefix) {
        const details = error.details || {};
        clearAuthErrors(prefix);
        const keyMap = { passwordConfirm: "passwordConfirm", password: "password", email: "email" };
        for (const [key, message] of Object.entries(details)) {
            const mappedKey = keyMap[key] || key;
            const errorElement = document.getElementById(`${prefix}-${mappedKey}-error`);
            const field = document.getElementById(`${prefix}-${mappedKey}`);
            if (errorElement) errorElement.textContent = message;
            if (field) field.setAttribute("aria-invalid", "true");
        }
        setAuthMessage(error.message || "No se pudo acceder.", "warning");
    }

    function showLogin() {
        loginForm.hidden = false;
        registerForm.hidden = true;
        showLoginButton.classList.add("button--primary");
        showLoginButton.classList.remove("button--ghost");
        showRegisterButton.classList.remove("button--primary");
        showRegisterButton.classList.add("button--ghost");
        showLoginButton.setAttribute("aria-selected", "true");
        showRegisterButton.setAttribute("aria-selected", "false");
        setAuthMessage("");
        clearAuthErrors("login");
        loginForm.querySelector("input")?.focus();
    }

    function showRegister() {
        loginForm.hidden = true;
        registerForm.hidden = false;
        showRegisterButton.classList.add("button--primary");
        showRegisterButton.classList.remove("button--ghost");
        showLoginButton.classList.remove("button--primary");
        showLoginButton.classList.add("button--ghost");
        showRegisterButton.setAttribute("aria-selected", "true");
        showLoginButton.setAttribute("aria-selected", "false");
        setAuthMessage("");
        clearAuthErrors("register");
        registerForm.querySelector("input")?.focus();
    }

    function showAuth() {
        currentUser = null;
        appView.hidden = true;
        authView.hidden = false;
        showLogin();
    }

    async function showApp(user) {
        currentUser = user;
        userEmail.textContent = user.email;
        authView.hidden = true;
        appView.hidden = false;
        await reload();
    }

    function clearErrors() {
        Object.keys(fieldErrors).forEach((key) => setFieldError(key, ""));
        setFormMessage("");
    }

    function setFieldError(key, message) {
        const field = fields[key];
        const error = fieldErrors[key];
        if (!field || !error) return;
        error.textContent = message;
        if (message) field.setAttribute("aria-invalid", "true"); else field.removeAttribute("aria-invalid");
        field.setAttribute("aria-describedby", error.id);
    }

    function applyProjectErrors(error) {
        clearErrors();
        for (const [key, message] of Object.entries(error.details || {})) {
            if (SESSION_FIELDS.has(key)) setFieldError(key, message);
        }
        setFormMessage(error.message || "Revisa los campos marcados.", "warning");
        const firstInvalidKey = Object.keys(error.details || {}).find((key) => SESSION_FIELDS.has(key));
        if (firstInvalidKey) fields[firstInvalidKey].focus();
    }

    function resetForm() {
        form.reset();
        fields.dueDate.min = todayISO();
        fields.status.value = "pendiente";
        fields.priority.value = "media";
        editingId = null;
        editingVersion = null;
        clearErrors();
        formTitle.textContent = "Nuevo proyecto";
        submitButton.textContent = "Crear proyecto";
        cancelEditButton.hidden = true;
    }

    function readForm() {
        return {
            name: fields.name.value.trim(),
            client: fields.client.value.trim(),
            summary: fields.summary.value.trim(),
            dueDate: fields.dueDate.value,
            status: fields.status.value,
            priority: fields.priority.value,
            stack: fields.stack.value.trim(),
        };
    }

    function renderDashboard(stats = {}) {
        setText("count-total", stats.total || 0);
        setText("count-pendiente", stats.pendiente || 0);
        setText("count-en-progreso", stats["en-progreso"] || 0);
        setText("count-completado", stats.completado || 0);
    }

    function formatDate(value) {
        if (!value) return "";
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
        if (!match) return "";
        return `${match[3]}/${match[2]}/${match[1]}`;
    }

    function formatDateTime(value) {
        if (!value) return "";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "";
        return date.toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });
    }

    function createButton(label, action, id, className = "button") {
        const button = document.createElement("button");
        button.type = "button";
        button.className = className;
        button.textContent = label;
        button.dataset.action = action;
        if (id) button.dataset.id = id;
        return button;
    }

    function renderTagList(technologies, ariaLabel = "Stack tecnológico") {
        const list = document.createElement("ul");
        list.className = "tag-list";
        list.setAttribute("aria-label", ariaLabel);
        if (technologies.length === 0) {
            const item = document.createElement("li");
            item.textContent = "Stack no indicado";
            list.append(item);
        } else {
            technologies.forEach((technology) => {
                const item = document.createElement("li");
                item.textContent = technology;
                list.append(item);
            });
        }
        return list;
    }

    function createProjectCard(project) {
        const article = document.createElement("article");
        article.className = "project-card";
        article.dataset.id = project.id;

        const header = document.createElement("div");
        header.className = "project-card__header";
        const name = document.createElement("h3");
        name.textContent = project.name;
        const status = document.createElement("span");
        status.className = `badge badge--${project.status}`;
        status.textContent = STATUS_LABELS[project.status] || project.status;
        header.append(name, status);

        const client = document.createElement("p");
        client.className = "project-card__client";
        client.textContent = project.client ? `Cliente: ${project.client}` : "Sin cliente indicado";

        const summary = document.createElement("p");
        summary.className = "project-card__summary";
        summary.textContent = project.summary || "Sin resumen";

        const meta = document.createElement("p");
        meta.className = "project-card__meta";
        const due = document.createElement("span");
        due.textContent = `Fecha límite: ${formatDate(project.dueDate) || "no indicada"}`;
        const priority = document.createElement("span");
        priority.className = `priority--${project.priority}`;
        priority.textContent = `Prioridad: ${PRIORITY_LABELS[project.priority] || project.priority}`;
        meta.append(due, priority);

        const actions = document.createElement("div");
        actions.className = "project-actions";
        actions.append(
            createButton("Ver", "view", project.id),
            createButton("Editar", "edit", project.id),
            createButton("Eliminar", "delete", project.id, "button button--danger")
        );

        article.append(header, client, summary, meta, renderTagList(project.stack || []), actions);
        return article;
    }

    function renderProjects() {
        projectList.replaceChildren(...currentProjects.map(createProjectCard));
        emptyState.hidden = currentProjects.length > 0;
        resultsCount.textContent = `${pagination.total || 0} proyectos`;

        const hasProjects = (pagination.total || 0) > 0;
        const emptyTitle = emptyState.querySelector("h3");
        const emptyText = emptyState.querySelector("p");
        if (!hasProjects && !filters.search && !filters.status && !filters.priority) {
            emptyTitle.textContent = "Aún no tienes proyectos";
            emptyText.textContent = "Crea tu primer proyecto con el formulario de arriba.";
        } else if (currentProjects.length === 0) {
            emptyTitle.textContent = "No hay resultados";
            emptyText.textContent = "Prueba con otra búsqueda o limpia los filtros.";
        }

        renderPagination();
    }

    function renderPagination() {
        paginationElement.replaceChildren();
        if (!pagination.totalPages || pagination.totalPages <= 1) return;

        const previous = createButton("Anterior", "page", null, "button button--ghost");
        previous.dataset.page = String(Math.max(1, pagination.page - 1));
        previous.disabled = !pagination.hasPrev;

        const pageInfo = document.createElement("span");
        pageInfo.textContent = `Página ${pagination.page} de ${pagination.totalPages}`;

        const next = createButton("Siguiente", "page", null, "button button--ghost");
        next.dataset.page = String(Math.min(pagination.totalPages, pagination.page + 1));
        next.disabled = !pagination.hasNext;

        paginationElement.append(previous, pageInfo, next);
    }

    function appendDefinition(list, term, description) {
        const wrapper = document.createElement("div");
        const dt = document.createElement("dt");
        const dd = document.createElement("dd");
        dt.textContent = term;
        dd.textContent = description;
        wrapper.append(dt, dd);
        list.append(wrapper);
    }

    function renderDetail(project) {
        if (!project) {
            selectedProjectId = null;
            detailPanel.hidden = true;
            detailContent.replaceChildren();
            return;
        }

        selectedProjectId = project.id;
        detailTitle.textContent = project.name;
        detailPanel.hidden = false;

        const grid = document.createElement("dl");
        grid.className = "detail-grid";
        appendDefinition(grid, "Cliente", project.client || "No indicado");
        appendDefinition(grid, "Estado", STATUS_LABELS[project.status] || project.status);
        appendDefinition(grid, "Prioridad", PRIORITY_LABELS[project.priority] || project.priority);
        appendDefinition(grid, "Fecha límite", formatDate(project.dueDate) || "No indicada");
        appendDefinition(grid, "Creado", formatDateTime(project.createdAt) || "No disponible");
        appendDefinition(grid, "Actualizado", formatDateTime(project.updatedAt) || "No disponible");
        appendDefinition(grid, "Versión", project.version || 1);

        const summary = document.createElement("div");
        summary.className = "full-width";
        const summaryTitle = document.createElement("dt");
        summaryTitle.textContent = "Resumen";
        const summaryContent = document.createElement("dd");
        summaryContent.className = "detail-summary";
        summaryContent.textContent = project.summary || "Sin resumen";
        summary.append(summaryTitle, summaryContent);
        grid.append(summary);

        const stackSection = document.createElement("div");
        stackSection.className = "full-width";
        const stackTitle = document.createElement("dt");
        stackTitle.textContent = "Stack tecnológico";
        const stackContent = document.createElement("dd");
        stackContent.append(renderTagList(project.stack || [], "Stack tecnológico"));
        stackSection.append(stackTitle, stackContent);
        grid.append(stackSection);

        const actions = document.createElement("div");
        actions.className = "detail-actions";
        actions.append(
            createButton("Editar", "edit", project.id),
            createButton("Eliminar", "delete", project.id, "button button--danger")
        );
        detailContent.replaceChildren(grid, actions);
    }

    async function renderSelectedDetail() {
        if (!selectedProjectId) { renderDetail(null); return; }
        try {
            const { project } = await api(`/api/projects/${encodeURIComponent(selectedProjectId)}`);
            renderDetail(project);
        } catch (error) {
            if (error.status === 404) renderDetail(null); else throw error;
        }
    }

    async function reload() {
        try {
            const query = new URLSearchParams({
                page: String(filters.page),
                limit: String(filters.limit),
                sort: filters.sort,
                order: filters.order,
            });
            if (filters.search.trim()) query.set("search", filters.search.trim());
            if (filters.status) query.set("status", filters.status);
            if (filters.priority) query.set("priority", filters.priority);

            const [stats, result] = await Promise.all([
                api("/api/projects/stats"),
                api(`/api/projects?${query}`),
            ]);
            renderDashboard(stats);
            currentProjects = result.items || [];
            pagination = result.pagination || { page: 1, totalPages: 1, total: 0 };
            filters.page = pagination.page || filters.page;
            renderProjects();
            await renderSelectedDetail();
            setStorageMessage("");
        } catch (error) {
            if (error.status === 401) { showAuth(); return; }
            setStorageMessage(error.message || "No se pudieron cargar los proyectos.");
            throw error;
        }
    }

    async function safeReload() {
        try { await reload(); } catch { /* error rendered in storage-message */ }
    }

    function notifyPeers() { channel?.postMessage("changed"); }

    async function viewProject(id, { scroll = true } = {}) {
        const { project } = await api(`/api/projects/${encodeURIComponent(id)}`);
        renderDetail(project);
        if (scroll) scrollToElement(detailPanel);
    }

    async function startEditing(id) {
        try {
            const { project } = await api(`/api/projects/${encodeURIComponent(id)}`);
            editingId = id;
            editingVersion = project.version;
            fields.name.value = project.name;
            fields.client.value = project.client;
            fields.summary.value = project.summary;
            fields.dueDate.value = project.dueDate;
            fields.status.value = project.status;
            fields.priority.value = project.priority;
            fields.stack.value = (project.stack || []).join(", ");

            clearErrors();
            formTitle.textContent = "Editar proyecto";
            submitButton.textContent = "Guardar cambios";
            cancelEditButton.hidden = false;
            scrollToElement(form);
            fields.name.focus();
        } catch (error) {
            setStorageMessage(error.message || "No se pudo abrir el proyecto.");
        }
    }

    async function deleteProject(id) {
        const project = currentProjects.find((item) => item.id === id);
        const name = project?.name || "este proyecto";
        const confirmed = window.confirm(`¿Eliminar el proyecto “${name}”? Esta acción no se puede deshacer.`);
        if (!confirmed) return;

        try {
            await api(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
            if (selectedProjectId === id) renderDetail(null);
            if (editingId === id) resetForm();
            await reload();
            setFormMessage("Proyecto eliminado.", "success");
            notifyPeers();
        } catch (error) {
            setFormMessage(error.message || "No se pudo eliminar.", "warning");
        }
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearErrors();

        const data = readForm();
        if (!data.name) { setFieldError("name", "El nombre es obligatorio."); fields.name.focus(); return; }
        if (!data.summary) { setFieldError("summary", "El resumen es obligatorio."); fields.summary.focus(); return; }
        if (data.dueDate && data.dueDate < todayISO()) {
            setFieldError("dueDate", "La fecha límite no puede estar en el pasado.");
            fields.dueDate.focus();
            return;
        }

        submitButton.disabled = true;
        try {
            if (editingId) {
                const id = editingId;
                await api(`/api/projects/${encodeURIComponent(id)}`, {
                    method: "PATCH",
                    body: JSON.stringify({ ...data, version: editingVersion }),
                });
                selectedProjectId = id;
                resetForm();
                await reload();
                setFormMessage("Proyecto actualizado.", "success");
            } else {
                const { project } = await api("/api/projects", { method: "POST", body: JSON.stringify(data) });
                selectedProjectId = project.id;
                resetForm();
                filters.page = 1;
                await reload();
                setFormMessage("Proyecto creado.", "success");
            }
            notifyPeers();
        } catch (error) {
            if (error.status === 409) {
                setFormMessage("El proyecto cambió en otra sesión. Recarga antes de guardar.", "warning");
                await safeReload();
            } else if (error.status === 401) {
                showAuth();
            } else {
                applyProjectErrors(error);
            }
        } finally {
            submitButton.disabled = false;
        }
    });

    cancelEditButton.addEventListener("click", resetForm);

    document.addEventListener("click", async (event) => {
        if (!(event.target instanceof Element)) return;
        const button = event.target.closest("button[data-action]");
        if (!button) return;

        const id = button.dataset.id || selectedProjectId;
        const action = button.dataset.action;

        if (action === "page") {
            filters.page = Number(button.dataset.page || 1);
            await safeReload();
            scrollToElement(projectList);
            return;
        }

        if (!id) return;
        if (action === "view") await viewProject(id);
        else if (action === "edit") await startEditing(id);
        else if (action === "delete") await deleteProject(id);
    });

    document.getElementById("close-detail").addEventListener("click", () => renderDetail(null));
    document.getElementById("logout").addEventListener("click", async () => {
        try { await api("/api/auth/logout", { method: "POST" }); } catch { /* logout locally anyway */ }
        resetForm();
        renderDetail(null);
        showAuth();
    });

    showLoginButton.addEventListener("click", showLogin);
    showRegisterButton.addEventListener("click", showRegister);

    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearAuthErrors("login");
        setAuthMessage("");
        try {
            const payload = await api("/api/auth/login", {
                method: "POST",
                body: JSON.stringify({
                    email: loginForm.elements.email.value.trim(),
                    password: loginForm.elements.password.value,
                }),
            });
            loginForm.reset();
            await showApp(payload.user);
        } catch (error) {
            showAuthErrors(error, "login");
        }
    });

    registerForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearAuthErrors("register");
        setAuthMessage("");

        const password = registerForm.elements.password.value;
        const passwordConfirm = registerForm.elements.passwordConfirm.value;
        if (password !== passwordConfirm) {
            const errorElement = document.getElementById("register-passwordConfirm-error");
            if (errorElement) errorElement.textContent = "Las contraseñas no coinciden.";
            document.getElementById("register-passwordConfirm")?.setAttribute("aria-invalid", "true");
            setAuthMessage("Las contraseñas no coinciden.", "warning");
            return;
        }

        try {
            const payload = await api("/api/auth/register", {
                method: "POST",
                body: JSON.stringify({ email: registerForm.elements.email.value.trim(), password }),
            });
            registerForm.reset();
            await showApp(payload.user);
        } catch (error) {
            showAuthErrors(error, "register");
        }
    });

    searchInput.addEventListener("input", () => {
        filters.search = searchInput.value;
        filters.page = 1;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(safeReload, 250);
    });

    filterStatus.addEventListener("change", () => { filters.status = filterStatus.value; filters.page = 1; safeReload(); });
    filterPriority.addEventListener("change", () => { filters.priority = filterPriority.value; filters.page = 1; safeReload(); });
    sortProjects.addEventListener("change", () => { filters.sort = sortProjects.value; filters.page = 1; safeReload(); });
    orderProjects.addEventListener("change", () => { filters.order = orderProjects.value; filters.page = 1; safeReload(); });

    clearFiltersButton.addEventListener("click", async () => {
        filters = { ...filters, search: "", status: "", priority: "", sort: "createdAt", order: "desc", page: 1 };
        searchInput.value = "";
        filterStatus.value = "";
        filterPriority.value = "";
        sortProjects.value = "createdAt";
        orderProjects.value = "desc";
        await safeReload();
        searchInput.focus();
    });

    document.getElementById("export-projects").addEventListener("click", async () => {
        try {
            const backup = await api("/api/projects/export");
            const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `freelanceflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
            document.body.append(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
            setFormMessage("Copia de seguridad exportada.", "success");
        } catch (error) { setFormMessage(error.message || "No se pudo exportar.", "warning"); }
    });

    document.getElementById("import-projects").addEventListener("click", () => importFile.click());
    importFile.addEventListener("change", async () => {
        const file = importFile.files?.[0];
        if (!file) return;
        try {
            const raw = JSON.parse(await file.text());
            const projects = Array.isArray(raw) ? raw : raw.projects;
            if (!Array.isArray(projects)) throw new Error("El archivo no contiene una lista de proyectos.");
            const result = await api("/api/projects/import", { method: "POST", body: JSON.stringify({ projects }) });
            await reload();
            const skipped = result.skipped?.length || 0;
            setFormMessage(`Importados: ${result.created}. Omitidos: ${skipped}.`, skipped ? "warning" : "success");
            notifyPeers();
        } catch (error) {
            setFormMessage(error.message || "No se pudo importar.", "warning");
        } finally { importFile.value = ""; }
    });

    channel?.addEventListener("message", () => { if (!appView.hidden) safeReload(); });

    Object.keys(fields).forEach((key) => fields[key].setAttribute("aria-describedby", fieldErrors[key].id));
    resetForm();

    (async () => {
        try {
            const { user } = await api("/api/auth/me");
            await showApp(user);
        } catch {
            showAuth();
        }
    })();
})();
