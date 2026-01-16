// Merkezi veri deposu: Anahtar -> { value: 'değer', clock: { node1: N, node2: M, ... }, timestamp: TS }
const dataStore = {}; 
const NODES = ['node1', 'node2']; 
let communicationDelay = 500;
let currentStrategy = 'VectorClock'; 

// --- Başlangıç ve Ayar İşleyicileri ---
document.addEventListener('DOMContentLoaded', () => {
    
    const delayInput = document.getElementById('delay');
    communicationDelay = parseInt(delayInput.value);
    delayInput.addEventListener('change', (e) => {
        communicationDelay = parseInt(e.target.value);
        logEvent(`İletişim Gecikmesi **${communicationDelay}ms** olarak ayarlandı.`);
    });
    
    const strategySelect = document.getElementById('strategy');
    currentStrategy = strategySelect.value;
    strategySelect.addEventListener('change', (e) => {
        currentStrategy = e.target.value;
        logEvent(`Çözümleme Stratejisi **${currentStrategy}** olarak değiştirildi.`);
    });

    updateStatus();
    logEvent('Simülasyon Başlatıldı. Lütfen stratejiyi ve değerleri kontrol edin.');
});

// --- Yardımcı Fonksiyonlar ---
function logEvent(message) {
    const logElement = document.getElementById('log');
    const listItem = document.createElement('li');
    listItem.innerHTML = message;
    logElement.prepend(listItem);
}

function updateStatus() {
    const statusText = JSON.stringify(dataStore, null, 2);
    document.getElementById('dataStoreStatus').textContent = statusText;
}

// --- Güncelleme Gönderme (Gecikmeli Simülasyon) ---
function sendUpdate(sourceNode) {
    const nodeIndex = sourceNode.slice(-1); 
    const key = document.getElementById(`key${nodeIndex}`).value;
    const value = document.getElementById(`value${nodeIndex}`).value;
    const timestamp = Date.now();
    
    if (!key || !value) {
        logEvent(`[${sourceNode}] Anahtar ve Değer boş olamaz!`);
        return;
    }

    // Gönderim anındaki mevcut Vektör Saatini al (Çakışma testi için CRITICAL)
    const existingEntry = dataStore[key];
    let initialClock = {};

    // Eğer bir değer varsa ve Vektör Saatleri kullanıyorsak, düğümün güncellediği saati al.
    if (existingEntry && currentStrategy === 'VectorClock') {
        initialClock = { ...existingEntry.clock };
    } else {
        NODES.forEach(n => initialClock[n] = 0);
    }
    // Gönderici düğümün saatini artırır.
    initialClock[sourceNode] = (initialClock[sourceNode] || 0) + 1;

    
    logEvent(`[**${sourceNode}**] Güncelleme gönderiliyor: K:<span style="font-weight:600">${key}</span>, V:<span style="font-weight:600">${value}</span>. (VC Hazırlandı: ${JSON.stringify(initialClock)}) (Gecikme: ${communicationDelay}ms)`);
    
    // İletişim Gecikmesi Simülasyonu
    setTimeout(() => {
        // processUpdate'e hazırlanan saati gönderiyoruz.
        processUpdate(sourceNode, key, value, timestamp, initialClock);
    }, communicationDelay);
}

// --- Çakışmayı Garanti Eden Tek Tuş İşlevi (CRITICAL) ---
function sendConcurrentUpdate() {
    const key1 = document.getElementById(`key1`).value;
    const key2 = document.getElementById(`key2`).value;

    if (!key1 || !key2 || key1 !== key2) {
        logEvent('🚨 **HATA:** Çakışma testi için Düğüm 1 ve Düğüm 2 **anahtarları aynı olmalı** ve boş bırakılmamalıdır.');
        return;
    }
    
    // Veri deposunu temizle ki, saatler sıfırdan başlasın ve çakışma oluşsun.
    // dataStore'u temizlemek sayfayı yenilemekten daha iyidir.
    for (const key in dataStore) {
        if (dataStore.hasOwnProperty(key)) {
            delete dataStore[key];
        }
    }
    updateStatus(); 
    
    logEvent('🔥🔥 **ÇAKIŞMA GARANTİLİ GÖNDERİM BAŞLATILDI** 🔥🔥');
    
    // Node 1'i gönder
    sendUpdate('node1');

    // Node 2'yi 10ms gecikmeyle gönder. Bu, çakışmanın oluşmasını sağlar.
    setTimeout(() => {
        sendUpdate('node2');
    }, 10); 
}

// --- Ana Mantık: Güncelleme İşleme ve Çakışma Çözümü ---
function processUpdate(sourceNode, key, newValue, newTimestamp, incomingClock) {
    logEvent(`[**${sourceNode}**] Güncelleme ulaştı: K:${key}, V:${newValue}. İşleniyor... (Gelen VC: ${JSON.stringify(incomingClock)})`);

    const existingEntry = dataStore[key];
    
    if (currentStrategy === 'LWW') {
        
        const currentTimestamp = existingEntry ? existingEntry.timestamp : 0;

        // LWW: Yeni zaman damgası mevcut olandan daha büyük veya eşitse kabul et.
        if (newTimestamp >= currentTimestamp) {
            dataStore[key] = { 
                value: newValue, 
                // LWW için VC teknik olarak gerekli değil ama tutarlılık için ekleyelim
                clock: incomingClock,
                timestamp: newTimestamp 
            };
            logEvent(`[**LWW**] Çözüldü. Yeni değer kabul edildi. (TS: ${newTimestamp})`);
        } else {
            logEvent(`[**LWW**] Gelen değer daha eski (TS: ${newTimestamp}). Görmezden gelindi.`);
        }


    } else if (currentStrategy === 'VectorClock') {
        
        if (!existingEntry) {
            // İlk yazma
            dataStore[key] = { value: newValue, clock: incomingClock };
            logEvent(`[**VC**] Yeni Anahtar Yazıldı: K:${key}.`);
        } else {
            const currentClock = existingEntry.clock;
            const comparisonResult = compareVectorClocks(currentClock, incomingClock);

            if (comparisonResult === 'CONCURRENT') {
                // 🚨 Çakışma Tespiti! (Sibling values)
                const storedValues = Array.isArray(existingEntry.value) ? existingEntry.value : [existingEntry.value];
                
                // Gelen değer, zaten depoda kardeş değer olarak bulunmuyorsa ekle.
                if (!storedValues.includes(newValue)) {
                    storedValues.push(newValue);
                }

                dataStore[key] = { value: storedValues, clock: incomingClock }; 
                logEvent(`🚨 **ÇAKIŞMA TESPİT EDİLDİ!** [VC] Değerler birleştirildi: **${storedValues.join(' | ')}**`);

            } else if (comparisonResult === 'NEWER') {
                // NEDENSEL SIRALI GÜNCELLEME
                dataStore[key] = { value: newValue, clock: incomingClock };
                logEvent(`[**VC**] Yeni değer, eskisinden daha güncel kabul edildi.`);
            
            } else if (comparisonResult === 'OLDER' || comparisonResult === 'EQUAL') {
                // ESKİ VEYA TEKRAR
                logEvent(`[**VC**] Gelen değer daha eski/aynı. Görmezden gelindi.`);
            }
        }
    }

    updateStatus();
}

// --- Vektör Saatleri Karşılaştırması ---
function compareVectorClocks(clockA, clockB) {
    let aIsNewerThanB = false; // A, B'nin görmediği bir olayı gördü mü?
    let bIsNewerThanA = false; // B, A'nın görmediği bir olayı gördü mü?
    
    // NODES dizisini ve saat nesnelerinin tüm anahtarlarını birleştirerek tam kapsamlı kontrol yapalım.
    const allNodes = new Set([...NODES, ...Object.keys(clockA), ...Object.keys(clockB)]);

    for (const node of allNodes) {
        const aVal = clockA[node] || 0;
        const bVal = clockB[node] || 0;

        if (aVal < bVal) {
            bIsNewerThanA = true; 
        }
        if (aVal > bVal) {
            aIsNewerThanB = true; 
        }
    }

    if (aIsNewerThanB && bIsNewerThanA) {
        return 'CONCURRENT'; // Çakışma: İki güncelleme de birbirinden bağımsız olayları içeriyor.
    } else if (bIsNewerThanA && !aIsNewerThanB) {
        return 'NEWER'; // B, A'dan nedensel olarak daha güncel (A'nın tüm olaylarını gördü ve fazlası var).
    } else if (aIsNewerThanB && !bIsNewerThanA) {
        return 'OLDER'; // A, B'den nedensel olarak daha güncel (Gelen (B), depodaki (A) değerden daha eski).
    } else {
        return 'EQUAL'; // Saatler eşit
    }
}