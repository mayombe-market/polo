"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Badge {
  text: string;
  color: string;
}

interface Tip {
  text: string;
}

interface FAQ {
  number: string;
  q: string;
  color: string;
  a?: string;
  intro?: string;
  items?: string[];
  badge?: Badge;
  tips?: Tip[];
  note?: string;
}

type Audience = "client" | "vendeur";

const FAQS: Record<Audience, FAQ[]> = {
  client: [
    {
      number: "01",
      q: "Comment commander ?",
      color: "#E8A838",
      items: [
        "Choisissez un produit et touchez « Commander maintenant ».",
        "Indiquez votre nom, votre téléphone, votre ville et votre quartier.",
        "Choisissez la livraison et le mode de paiement, puis confirmez.",
      ],
      note: "Pas besoin de créer un compte pour commander.",
    },
    {
      number: "02",
      q: "Dois-je créer un compte ?",
      color: "#3B82F6",
      a: "Non. Vous pouvez commander sans compte : vous recevez un lien pour suivre votre commande. Avec un compte, vous retrouvez en plus vos commandes, vos favoris, vos messages et vos notifications au même endroit.",
    },
    {
      number: "03",
      q: "Comment payer ?",
      color: "#22C55E",
      items: [
        "MTN Mobile Money ou Airtel Money : vous envoyez l'argent directement au vendeur (son numéro et le montant s'affichent), puis vous indiquez le numéro de la transaction.",
        "Paiement à la livraison : vous payez en espèces quand vous recevez votre colis.",
      ],
      note: "Le site ne vous propose que les modes de paiement acceptés par le vendeur. Aucune carte bancaire n'est demandée.",
    },
    {
      number: "04",
      q: "Est-ce sûr de payer le vendeur directement ?",
      color: "#A855F7",
      items: [
        "Chaque vendeur est vérifié par notre équipe (pièce d'identité).",
        "Le vendeur doit confirmer qu'il a bien reçu votre argent. S'il ne le reçoit pas, la commande est annulée.",
        "Regardez ses badges Mayombe Confiance et les avis des autres clients sur sa boutique.",
      ],
      note: "Si le paiement à la livraison est proposé, vous payez seulement quand vous avez le colis en main.",
    },
    {
      number: "05",
      q: "Comment se passe la livraison ?",
      color: "#06B6D4",
      a: "Chaque vendeur organise sa livraison : il vous livre (ou son livreur), ou vous récupérez le colis à sa boutique. Les frais éventuels sont affichés avant que vous confirmiez la commande.",
    },
    {
      number: "06",
      q: "À quoi sert mon code de livraison ?",
      color: "#F97316",
      items: [
        "Après votre commande, vous recevez un code de 6 caractères et un QR code.",
        "Donnez ce code (ou faites scanner le QR) seulement quand vous avez votre colis en main. Jamais avant.",
        "Le vendeur le valide : votre commande passe « livrée ». Une fois utilisé, le code ne fonctionne plus.",
      ],
    },
    {
      number: "07",
      q: "Comment suivre ma commande ?",
      color: "#3B82F6",
      a: "Avec un compte : dans « Mes commandes », et vous recevez une notification à chaque étape. Sans compte : avec le lien de suivi reçu après la commande.",
    },
    {
      number: "08",
      q: "Comment donner mon avis sur un vendeur ?",
      color: "#E8A838",
      a: "Une fois votre commande livrée, touchez « Donner mon avis » dans vos commandes, sur votre page de suivi, ou en scannant le QR code de l'étiquette du colis. Votre avis s'affiche sur la boutique et aide les autres clients.",
    },
    {
      number: "09",
      q: "J'ai un problème avec ma commande",
      color: "#F43F5E",
      a: "Contactez d'abord le vendeur (messages ou WhatsApp depuis sa boutique). Si le problème n'est pas réglé, appelez-nous au 06 495 62 79 ou au 05 573 82 30 : notre équipe vous aide.",
    },
    {
      number: "10",
      q: "Est-ce payant pour les clients ?",
      color: "#22C55E",
      a: "Non. Vous payez seulement le prix du produit et, s'il y en a, les frais de livraison affichés avant la commande.",
      badge: { text: "Aucun frais caché", color: "#22C55E" },
    },
  ],
  vendeur: [
    {
      number: "01",
      q: "Combien ça coûte de vendre sur Mayombe Market ?",
      color: "#22C55E",
      a: "Rien. L'inscription, la publication de vos produits et vos ventes sont 100 % gratuites. Mayombe Market ne prend aucune commission.",
      badge: { text: "100 % gratuit", color: "#22C55E" },
    },
    {
      number: "02",
      q: "Comment devenir vendeur ?",
      color: "#E8A838",
      items: [
        "Inscrivez-vous en choisissant « Vendre ».",
        "Remplissez les informations de votre boutique.",
        "Envoyez votre pièce d'identité pour la vérification.",
        "Après validation par notre équipe, vos produits sont visibles par tous.",
      ],
    },
    {
      number: "03",
      q: "Qui peut vendre ?",
      color: "#3B82F6",
      items: [
        "Toute personne majeure (18 ans et plus) avec une pièce d'identité valide et un téléphone actif.",
        "Commerçants, artisans, créateurs, entrepreneurs : formels ou non.",
        "Produits légaux au Congo uniquement : pas de contrefaçon ni de produit dangereux.",
      ],
    },
    {
      number: "04",
      q: "Comment ajouter un produit ?",
      color: "#F97316",
      a: "Dans votre espace vendeur, ouvrez « Produits » puis « Ajouter » : photos, nom, prix, stock et description, sur une seule page. Les petits « ? » vous expliquent chaque champ.",
    },
    {
      number: "05",
      q: "Comment suis-je payé ?",
      color: "#22C55E",
      items: [
        "Le client vous paie directement : MTN Mobile Money ou Airtel Money sur vos numéros, ou en espèces à la livraison.",
        "Enregistrez vos numéros dans « Paiements » et indiquez si vous acceptez le paiement à la livraison.",
      ],
      note: "Mayombe Market ne touche jamais votre argent et ne prend rien sur vos ventes.",
    },
    {
      number: "06",
      q: "Que faire quand je reçois une commande ?",
      color: "#F43F5E",
      items: [
        "Vous recevez une notification.",
        "Mobile Money : vérifiez votre téléphone, puis touchez « Paiement reçu » ou « Paiement non reçu ».",
        "Paiement à la livraison : touchez « Accepter » ou « Refuser ».",
        "Préparez le colis (vous pouvez imprimer une étiquette depuis « Commandes »).",
      ],
    },
    {
      number: "07",
      q: "Comment valider la livraison ?",
      color: "#F97316",
      a: "À la remise du colis, le client vous donne son code de 6 caractères ou vous montre son QR code. Tapez le code dans « Commandes », ou scannez le QR avec l'appareil photo de votre téléphone. La commande passe « livrée » et la vente compte pour vos badges.",
      note: "Ne demandez jamais le code avant d'avoir remis le colis.",
    },
    {
      number: "08",
      q: "Qui fait la livraison ?",
      color: "#06B6D4",
      a: "Vous : vous livrez vous-même ou avec votre livreur, ou le client récupère le colis à votre boutique. Vous pouvez aussi livrer dans d'autres villes si vous le souhaitez.",
    },
    {
      number: "09",
      q: "À quoi servent les badges ?",
      color: "#A855F7",
      intro: "Les badges Mayombe Confiance montrent aux clients qu'ils peuvent vous faire confiance. Ils s'affichent sur votre boutique :",
      items: [
        "Identité vérifiée",
        "5 ventes réussies, puis Vendeur expérimenté",
        "Excellence client (grâce aux bons avis)",
        "Rencontré par Mayombe (après 10 ventes et 1 mois)",
      ],
      note: "Suivez votre progression dans « Mes objectifs », sur l'accueil de votre espace vendeur.",
    },
    {
      number: "10",
      q: "Comment vendre plus ?",
      color: "#E8A838",
      tips: [
        { text: "Publiez plusieurs produits avec de belles photos et un prix clair" },
        { text: "Partagez le lien de votre boutique sur WhatsApp, Facebook, TikTok…" },
        { text: "Répondez vite aux clients" },
        { text: "Demandez un avis après chaque livraison" },
      ],
    },
  ],
};

export default function FAQPage() {
  const [audience, setAudience] = useState<Audience>("client");
  const [expandedId, setExpandedId] = useState<string | null>("01");
  const faqs = FAQS[audience];
  const router = useRouter();

  return (
    <div style={{ background: "#fafafa", minHeight: "100vh" }}>
      <style>{`
        @keyframes condCardIn {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .faq-card {
          animation: condCardIn 0.4s ease-out both;
          transition: box-shadow 0.3s ease, border-color 0.3s ease;
        }
        .faq-card:hover {
          box-shadow: 0 8px 28px rgba(0,0,0,0.08);
        }
        .faq-header {
          transition: background 0.3s ease;
        }
        .faq-header:hover {
          filter: brightness(0.97);
        }
        .tip-card {
          transition: transform 0.2s ease, box-shadow 0.2s ease;
        }
        .tip-card:hover {
          transform: translateY(-3px);
          box-shadow: 0 6px 20px rgba(0,0,0,0.06);
        }
        .back-btn {
          transition: all 0.3s ease;
        }
        .back-btn:hover {
          transform: translateX(-4px);
          box-shadow: 0 4px 16px rgba(232,168,56,0.25);
        }
        @media (max-width: 640px) {
          .tips-grid { grid-template-columns: 1fr !important; }
          .faq-body { padding-left: 20px !important; padding-right: 20px !important; }
          .faq-header { padding: 16px 18px !important; }
        }
      `}</style>

      {/* TOP BAR */}
      <div style={{
        maxWidth: 800, margin: "0 auto", padding: "24px 20px 0",
        display: "flex", justifyContent: "space-between", alignItems: "center",
      }}>
        <h1 style={{
          fontSize: 26, fontWeight: 800, margin: 0, letterSpacing: "-0.5px",
          background: "linear-gradient(135deg, #1a1a2e, #E8A838)",
          WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
        }}>
          FAQ
        </h1>
        <button
          className="back-btn"
          onClick={() => router.back()}
          style={{
            display: "flex", alignItems: "center", gap: 8,
            padding: "10px 20px", borderRadius: 50,
            background: "#1a1a2e", border: "none",
            color: "#E8A838", fontSize: 14, fontWeight: 600,
            cursor: "pointer",
          }}
        >
          ← Retour
        </button>
      </div>

      {/* Breadcrumb */}
      <div style={{
        maxWidth: 800, margin: "0 auto", padding: "12px 20px 0",
        display: "flex", alignItems: "center", gap: 6,
        fontSize: 12, color: "#bbb",
      }}>
        <a href="/" style={{ color: "#ccc", textDecoration: "none", transition: "color 0.2s" }}
          onMouseEnter={e => e.currentTarget.style.color = "#E8A838"}
          onMouseLeave={e => e.currentTarget.style.color = "#ccc"}
        >Accueil</a>
        <span style={{ color: "#ddd" }}>›</span>
        <span style={{ color: "#999" }}>FAQ</span>
      </div>

      <div style={{ maxWidth: 800, margin: "0 auto", padding: "28px 20px 0" }}>

        {/* BANNER */}
        <div style={{
          display: "flex", alignItems: "center", gap: 16,
          background: "white", borderRadius: 16,
          padding: "20px 28px", marginBottom: 32,
          boxShadow: "0 2px 12px rgba(0,0,0,0.06)",
          borderLeft: "4px solid #E8A838",
        }}>
          <div style={{
            width: 52, height: 52, borderRadius: 14,
            background: "#E8A83810",
            display: "flex", alignItems: "center", justifyContent: "center",
            flexShrink: 0,
          }}>
            <div style={{
              width: 20, height: 20, borderRadius: 6,
              background: "linear-gradient(135deg, #E8A838, #F97316)",
            }} />
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#E8A838", marginBottom: 2 }}>
              Questions fréquentes
            </div>
            <div style={{ fontSize: 14, color: "#666", lineHeight: 1.6 }}>
              Les réponses aux questions les plus fréquentes sur Mayombe Market. Tout est gratuit, pour les clients comme pour les vendeurs.
            </div>
          </div>
        </div>

        {/* Choix client / vendeur */}
        <div role="tablist" aria-label="Type de questions" style={{
          display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6,
          background: "white", padding: 6, borderRadius: 14, marginBottom: 20,
          boxShadow: "0 2px 8px rgba(0,0,0,0.04)",
        }}>
          {([["client", "Je suis client"], ["vendeur", "Je suis vendeur"]] as const).map(([key, label]) => {
            const active = audience === key;
            return (
              <button
                key={key}
                role="tab"
                aria-selected={active}
                onClick={() => { setAudience(key); setExpandedId("01"); }}
                style={{
                  padding: "12px 8px", borderRadius: 10, border: "none", cursor: "pointer",
                  fontSize: 14, fontWeight: 700,
                  background: active ? "#1a1a2e" : "transparent",
                  color: active ? "#E8A838" : "#666",
                  transition: "all 0.2s",
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* FAQS */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {faqs.map((f, idx) => {
            const isExpanded = expandedId === f.number;
            return (
              <div
                key={`${audience}-${f.number}`}
                className="faq-card"
                style={{
                  background: "white", borderRadius: 16,
                  overflow: "hidden",
                  boxShadow: isExpanded
                    ? `0 8px 32px ${f.color}15`
                    : "0 2px 8px rgba(0,0,0,0.04)",
                  border: `2px solid ${isExpanded ? f.color + "30" : "transparent"}`,
                  animationDelay: `${idx * 0.06}s`,
                }}
              >
                <button
                  className="faq-header"
                  onClick={() => setExpandedId(isExpanded ? null : f.number)}
                  style={{
                    width: "100%", padding: "22px 28px",
                    border: "none",
                    background: isExpanded ? `${f.color}06` : "white",
                    cursor: "pointer",
                    display: "flex", alignItems: "center", gap: 16,
                    textAlign: "left",
                  }}
                >
                  <div style={{
                    width: 48, height: 48, borderRadius: 14,
                    background: isExpanded ? f.color : `${f.color}12`,
                    color: isExpanded ? "white" : f.color,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontWeight: 800, fontSize: 15, flexShrink: 0,
                    transition: "all 0.3s",
                  }}>
                    {f.number}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{
                      fontSize: 11, fontWeight: 700, color: f.color,
                      textTransform: "uppercase", letterSpacing: 2,
                      marginBottom: 2, opacity: 0.7,
                    }}>
                      Question {f.number}
                    </div>
                    <div style={{ fontSize: 17, fontWeight: 700, color: "#1a1a2e" }}>
                      {f.q}
                    </div>
                  </div>
                  <div style={{
                    width: 32, height: 32, borderRadius: 8,
                    background: isExpanded ? `${f.color}18` : "#f5f5f5",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 14, color: isExpanded ? f.color : "#999",
                    transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)",
                    transition: "all 0.3s", flexShrink: 0,
                  }}>
                    ▼
                  </div>
                </button>

                {isExpanded && (
                  <div className="faq-body" style={{ padding: "0 28px 28px", paddingLeft: 92 }}>
                    {f.a && (
                      <p style={{ fontSize: 15, lineHeight: 1.8, color: "#555", margin: 0 }}>
                        {f.a}
                      </p>
                    )}

                    {f.badge && (
                      <div style={{ marginTop: 12 }}>
                        <span style={{
                          background: `${f.badge.color}12`,
                          color: f.badge.color,
                          padding: "6px 16px", borderRadius: 50,
                          fontSize: 13, fontWeight: 700,
                        }}>
                          ✓ {f.badge.text}
                        </span>
                      </div>
                    )}

                    {f.intro && (
                      <p style={{ fontSize: 15, lineHeight: 1.8, color: "#555", margin: "0 0 12px" }}>
                        {f.intro}
                      </p>
                    )}

                    {f.items && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {f.items.map((item, ii) => (
                          <div key={ii} style={{
                            display: "flex", alignItems: "flex-start", gap: 12,
                            padding: "10px 14px", borderRadius: 10, background: "#fafafa",
                          }}>
                            <div style={{
                              width: 22, height: 22, borderRadius: 6,
                              background: `${f.color}12`, color: f.color,
                              display: "flex", alignItems: "center", justifyContent: "center",
                              fontSize: 12, fontWeight: 700, flexShrink: 0, marginTop: 1,
                            }}>
                              ✓
                            </div>
                            <span style={{ fontSize: 14, color: "#444", lineHeight: 1.6 }}>
                              {item}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {f.tips && (
                      <div
                        className="tips-grid"
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(2, 1fr)",
                          gap: 10,
                        }}
                      >
                        {f.tips.map((tip, j) => (
                          <div key={j} className="tip-card" style={{
                            background: "#fafafa", borderRadius: 12,
                            padding: "16px 14px", textAlign: "center",
                            border: "1px solid #eee",
                          }}>
                            <div style={{
                              width: 32, height: 32, borderRadius: 10,
                              background: `${f.color}10`,
                              display: "flex", alignItems: "center", justifyContent: "center",
                              margin: "0 auto 8px",
                            }}>
                              <div style={{
                                width: 10, height: 10, borderRadius: 3,
                                background: f.color, opacity: 0.6,
                              }} />
                            </div>
                            <span style={{ fontSize: 13, color: "#555", lineHeight: 1.5 }}>
                              {tip.text}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {f.note && (
                      <div style={{
                        marginTop: 14, padding: "12px 16px", borderRadius: 10,
                        background: `${f.color}06`,
                        borderLeft: `3px solid ${f.color}`,
                        fontSize: 13, lineHeight: 1.7, color: "#555", fontStyle: "italic",
                      }}>
                        {f.note}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Pour aller plus loin */}
        <div style={{
          marginTop: 28, padding: "20px 24px", borderRadius: 16, background: "white",
          boxShadow: "0 2px 8px rgba(0,0,0,0.04)", fontSize: 14, color: "#555", lineHeight: 1.7,
        }}>
          {audience === "client" ? (
            <>Besoin d'aide pas à pas ? Lisez <a href="/comment-commander" style={{ color: "#E8A838", fontWeight: 700 }}>Comment commander</a> et <a href="/acheter-en-confiance" style={{ color: "#E8A838", fontWeight: 700 }}>Acheter en confiance</a>.</>
          ) : (
            <>Tout est expliqué avec des images dans le <a href="/guide-vendeur" style={{ color: "#E8A838", fontWeight: 700 }}>guide vendeur</a>. Pas encore inscrit ? <a href="/devenir-vendeur" style={{ color: "#E8A838", fontWeight: 700 }}>Devenir vendeur</a>.</>
          )}
          {" "}Une autre question ? Appelez le 06 495 62 79 ou le 05 573 82 30.
        </div>

        {/* Bottom spacer */}
        <div style={{ height: 60 }} />
      </div>
    </div>
  );
}
