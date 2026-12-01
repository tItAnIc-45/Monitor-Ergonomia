
const URL_MODELO = "./my-pose-model/";

const UMBRAL = 0.8;
const TIEMPO_ALERTA = 3000;

let model;
let webcam;
let activo = false;
let animationId;
let session = 0;

let alertas = 0;
let inicioMalaPostura = null;
let alertaEmitida = false;

const clases = [
    {
        nombre: "Postura correcta",
        color: "#16a34a"
    },
    {
        nombre: "Postura incorrecta",
        color: "#dc2626"
    },
    {
        nombre: "Ausencia",
        color: "#d97706"
    }
];

const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

const estado = document.getElementById("estado");
const confianza = document.getElementById("confianza");
const metricas = document.getElementById("metricas");
const contador = document.getElementById("contadorAlertas");
const temporizador = document.getElementById("temporizador");
const conexion = document.getElementById("conexion");
const mensaje = document.getElementById("mensaje");
const placeholder = document.getElementById("placeholder");

const btnIniciar = document.getElementById("btnIniciar");
const btnDetener = document.getElementById("btnDetener");
const alertaVoz = document.getElementById("alertaVoz");

btnIniciar.addEventListener("click", iniciar);
btnDetener.addEventListener("click", detener);

document.getElementById("btnReiniciar")
    .addEventListener("click", () => {
        alertas = 0;
        contador.textContent = "0";
    });

alertaVoz.addEventListener("change", () => {
    if (!alertaVoz.checked && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
    }
});

function crearMetricas() {
    metricas.innerHTML = "";

    clases.forEach((clase, i) => {
        const fila = document.createElement("div");
        fila.className = "metric";

        fila.innerHTML = `
            <div class="metric-header">
                <span>${clase.nombre}</span>
                <strong id="prob-${i}"
                    style="color:${clase.color}">
                    0.0%
                </strong>
            </div>

            <div class="progress">
                <div class="fill"
                    id="bar-${i}"
                    style="background:${clase.color}">
                </div>
            </div>
        `;

        metricas.appendChild(fila);
    });
}

crearMetricas();

async function iniciar() {

    if (activo || btnIniciar.disabled) return;

    btnIniciar.disabled = true;
    mensaje.textContent = "";
    estado.textContent = "Cargando modelo...";
    conexion.textContent = "Cargando";

    const currentSession = ++session;

    try {

        if (!model) {
            model = await tmPose.load(
                URL_MODELO + "model.json",
                URL_MODELO + "metadata.json"
            );
        }

        webcam = new tmPose.Webcam(400, 400, true);

        await webcam.setup();
        await webcam.play();

        placeholder.style.display = "none";

        activo = true;

        conexion.textContent = "En vivo";
        conexion.classList.add("active");

        btnDetener.disabled = false;

        loop(currentSession);

    } catch (error) {

        detener();

        mensaje.textContent =
            "Error al cargar el modelo o iniciar la cámara.";

        console.error(error);
    }
}

async function loop(currentSession) {

    if (!activo || currentSession !== session) return;

    try {

        webcam.update();

        const { pose, posenetOutput } =
            await model.estimatePose(webcam.canvas);

        if (!activo || currentSession !== session) return;

        const predicciones =
            await model.predict(posenetOutput);

        if (!activo || currentSession !== session) return;

        mostrarPredicciones(predicciones);

        dibujarEsqueleto(pose);

        animationId = requestAnimationFrame(
            () => loop(currentSession)
        );

    } catch (error) {

        if (currentSession !== session) return;

        detener();

        mensaje.textContent = "Error durante el monitoreo.";

        console.error(error);
    }
}

function mostrarPredicciones(predicciones) {

    let mejor = predicciones[0];

    predicciones.forEach(prediccion => {

        const nombre =
            prediccion.className.toLowerCase().trim();

        const indice = clases.findIndex(
            clase => clase.nombre.toLowerCase() === nombre
        );

        const porcentaje = prediccion.probability * 100;

        if (indice !== -1) {

            document.getElementById("prob-" + indice)
                .textContent = porcentaje.toFixed(1) + "%";

            document.getElementById("bar-" + indice)
                .style.width = porcentaje + "%";
        }

        if (prediccion.probability > mejor.probability) {
            mejor = prediccion;
        }
    });

    const nombre = mejor.className.toLowerCase().trim();

    confianza.textContent =
        (mejor.probability * 100).toFixed(1) +
        "% de confianza";

    // Predicciones con confianza insuficiente

    if (mejor.probability < UMBRAL) {

        inicioMalaPostura = null;

        cambiarEstado(
            "Postura no determinada",
            "#647b82",
            null
        );

        temporizador.textContent = "";

        return;
    }

    // Postura correcta

    if (nombre === "postura correcta") {

        reiniciarEpisodio();

        cambiarEstado(
            "Postura correcta",
            "#16a34a",
            "luzVerde"
        );
    }

    // Usuario ausente

    else if (nombre === "ausencia") {

        reiniciarEpisodio();

        cambiarEstado(
            "Ausente / En pausa",
            "#b45309",
            "luzAmarilla"
        );
    }

    // Postura incorrecta

    else if (nombre === "postura incorrecta") {

        controlarMalaPostura();
    }
}

function controlarMalaPostura() {

    const ahora = performance.now();

    if (inicioMalaPostura === null) {
        inicioMalaPostura = ahora;
    }

    const transcurrido = ahora - inicioMalaPostura;

    // Reto adicional: esperar 3 segundos continuos

    if (transcurrido <= TIEMPO_ALERTA) {

        cambiarEstado(
            "Verificando postura",
            "#b45309",
            null
        );

        const restante =
            (TIEMPO_ALERTA - transcurrido) / 1000;

        temporizador.textContent =
            "Verificando: " +
            restante.toFixed(1) +
            " segundos";

        return;
    }

    cambiarEstado(
        "Corrige tu postura",
        "#dc2626",
        "luzRoja"
    );

    temporizador.textContent =
        "Postura incorrecta durante más de 3 segundos.";

    // Registrar una sola alerta por episodio

    if (!alertaEmitida) {

        alertas++;
        contador.textContent = alertas;

        alertaEmitida = true;

        emitirAlertaVoz();
    }
}

function emitirAlertaVoz() {

    if (!alertaVoz.checked) return;

    if ("speechSynthesis" in window) {

        window.speechSynthesis.cancel();

        const voz = new SpeechSynthesisUtterance(
            "Corrige tu postura"
        );

        voz.lang = "es-PE";
        voz.rate = 0.95;
        voz.volume = 1;

        window.speechSynthesis.speak(voz);
    }
}

function cambiarEstado(texto, color, luzActiva) {

    estado.textContent = texto;
    estado.style.color = color;

    document.querySelectorAll(".luz").forEach(luz => {
        luz.classList.remove("encendida");
    });

    if (luzActiva) {

        document.getElementById(luzActiva)
            .classList.add("encendida");
    }
}

function reiniciarEpisodio() {

    inicioMalaPostura = null;
    alertaEmitida = false;
    temporizador.textContent = "";
}

function dibujarEsqueleto(pose) {

    if (!webcam.canvas) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.drawImage(
        webcam.canvas,
        0,
        0,
        canvas.width,
        canvas.height
    );

    if (pose) {

        const minConfianza = 0.5;

        tmPose.drawKeypoints(
            pose.keypoints,
            minConfianza,
            ctx
        );

        tmPose.drawSkeleton(
            pose.keypoints,
            minConfianza,
            ctx
        );
    }
}

function detener() {

    activo = false;
    session++;

    cancelAnimationFrame(animationId);

    if (webcam) {
        try {
            webcam.stop();
        } catch (error) {
            console.error(error);
        }

        webcam = null;
    }

    if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    placeholder.style.display = "flex";

    conexion.textContent = "Inactivo";
    conexion.classList.remove("active");

    btnIniciar.disabled = false;
    btnDetener.disabled = true;

    cambiarEstado("En espera", "#19363d", null);

    confianza.textContent = "Sin predicciones";

    reiniciarEpisodio();
    crearMetricas();
}

document.addEventListener("visibilitychange", () => {
    if (document.hidden && activo) {
        detener();
    }
});
