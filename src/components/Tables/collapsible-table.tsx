"use client"

import { useState } from "react"
import { ChevronRight, ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
// import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from "@/components/ui/dialog"
import {
    Id,
    //  Doc
} from "convex/_generated/dataModel"

// import { useSeePaymentDetailsModal } from "@/hooks/see-payment-details"
// import { useQuery } from "convex/react"
// import { api } from "../../../convex/_generated/api"


type PartidaItem = {
    id: number;
    name: string;
    familias: {
        id: number;
        name: string;
        subpartidas: {
            _id: Id<"partidas">;
            description: string;
            specification: string;
        }[];
    }[];
}[] | undefined


export function CollapsibleTable({ data }: { data: PartidaItem }) {
    const [expandedPartidas, setExpandedPartidas] = useState<Set<number>>(new Set())
    const [expandedFamilias, setExpandedFamilias] = useState<Set<number>>(new Set())

    const togglePartida = (id: number) => {
        const newExpanded = new Set(expandedPartidas)
        if (newExpanded.has(id)) {
            newExpanded.delete(id)
        } else {
            newExpanded.add(id)
        }
        setExpandedPartidas(newExpanded)
    }

    const toggleFamilia = (id: number) => {
        const newExpanded = new Set(expandedFamilias)
        if (newExpanded.has(id)) {
            newExpanded.delete(id)
        } else {
            newExpanded.add(id)
        }
        setExpandedFamilias(newExpanded)
    }

    return (
        <Card className="w-full overflow-hidden">
            {/* Header */}
            <div className="grid grid-cols-5 gap-4 p-4 bg-muted border-b font-semibold text-foreground">
                <div>ID</div>
                <div>PARTIDA</div>
                <div>FAMILIA</div>
                <div>SUBPARTIDA</div>
                <div>---</div>
            </div>

            {/* Table Body */}
            <div className="max-h-96 overflow-y-auto">
                {data?.map((partida) => {
                    const isPartidaExpanded = expandedPartidas.has(partida.id)

                    return (
                        <div key={partida.id}>
                            {/* PARTIDA Row */}
                            <div className="grid grid-cols-5 gap-4 p-3 border-b border-border hover:bg-background transition-colors bg-card">
                                <div className="flex items-center gap-2">
                                    <Button type="button" variant="ghost" size="sm" className="h-6 w-6 p-0" aria-expanded={isPartidaExpanded} aria-label={`${isPartidaExpanded ? "Contraer" : "Expandir"} ${partida.name}`} onClick={() => togglePartida(partida.id)}>
                                        {isPartidaExpanded ? <ChevronDown className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}
                                    </Button>
                                    <span className="text-sm font-medium text-success">{partida.id}</span>
                                </div>
                                <div className="font-bold text-foreground">{partida.name}</div>
                                <div></div>
                                <div></div>
                                <div></div>
                            </div>

                            {/* FAMILIA Rows */}
                            {isPartidaExpanded &&
                                partida.familias.map((familia) => {
                                    const isFamiliaExpanded = expandedFamilias.has(familia.id)

                                    return (
                                        <div key={familia.id}>
                                            {/* FAMILIA Row */}
                                            <div
                                                className="grid grid-cols-5 gap-4 p-3 border-b border-border hover:bg-background transition-colors bg-background"
                                                style={{ paddingLeft: "32px" }}
                                            >
                                                <div className="flex items-center gap-2">
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-6 w-6 p-0"
                                                        aria-expanded={isFamiliaExpanded}
                                                        aria-label={`${isFamiliaExpanded ? "Contraer" : "Expandir"} ${familia.name}`}
                                                        onClick={() => toggleFamilia(familia.id)}
                                                    >
                                                        {isFamiliaExpanded ? (
                                                            <ChevronDown className="h-4 w-4" aria-hidden="true" />
                                                        ) : (
                                                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                                        )}
                                                    </Button>
                                                    <span className="text-sm font-medium text-info">{familia.id}</span>
                                                </div>
                                                <div></div>
                                                <div className="font-semibold text-foreground">{familia.name}</div>
                                                <div></div>
                                                <div></div>
                                            </div>

                                            {/* SUBPARTIDA Rows */}
                                            {isFamiliaExpanded &&
                                                familia.subpartidas.map((subpartida) => (
                                                    <div
                                                        key={subpartida._id}
                                                        className="grid grid-cols-5 gap-4 p-3 border-b border-border hover:bg-background transition-colors bg-info-muted"
                                                        style={{ paddingLeft: "52px" }}
                                                    >
                                                        <div className="flex items-center gap-2">
                                                            <div className="w-6" />
                                                            <span className="text-sm font-medium text-foreground">{subpartida._id}</span>
                                                        </div>
                                                        <div></div>
                                                        <div></div>
                                                        <div className="text-foreground">
                                                            <div className="font-medium">{subpartida.description}</div>
                                                            <div className="text-sm text-muted-foreground">{subpartida.specification}</div>
                                                        </div>
                                                        <div className="flex justify-end">
                                                        </div>
                                                    </div>
                                                ))}
                                        </div>
                                    )
                                })}
                        </div>
                    )
                })}
            </div>
        </Card>
    )
}
